import json
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.models import DatasetRecord, InsightSummary, TrainingRun
from backend.rag_engine import (
    MONTH_NAMES_ID,
    _normalize_region,
    compute_local_xai_context,
    retrieve_agronomy_context,
)

try:
    from google import genai
    from google.genai import types

    HAS_GOOGLE_GENAI = True
except ImportError:
    HAS_GOOGLE_GENAI = False

BASE_DIR = Path(__file__).resolve().parent
FAQ_PATH = BASE_DIR / "knowledge" / "chatbot_faq.json"

BALI_REGIONS: Dict[str, str] = {
    "badung": "Badung",
    "bangli": "Bangli",
    "buleleng": "Buleleng",
    "gianyar": "Gianyar",
    "jembrana": "Jembrana",
    "karangasem": "Karangasem",
    "klungkung": "Klungkung",
    "tabanan": "Tabanan",
    "denpasar": "Denpasar",
}

MONTH_KEYWORD_MAP: Dict[str, int] = {
    "januari": 1,
    "jan": 1,
    "februari": 2,
    "feb": 2,
    "maret": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "mei": 5,
    "juni": 6,
    "jun": 6,
    "juli": 7,
    "jul": 7,
    "agustus": 8,
    "agu": 8,
    "ags": 8,
    "september": 9,
    "sep": 9,
    "oktober": 10,
    "okt": 10,
    "november": 11,
    "nov": 11,
    "desember": 12,
    "des": 12,
}

HUMAN_FEATURE_LABELS: Dict[str, str] = {
    "produktivitas_lag1": "Hasil Panen Bulan Lalu",
    "produktivitas lag-1": "Hasil Panen Bulan Lalu",
    "produktivitas_roll3_lag1": "Rata-rata Panen 3 Bulan Terakhir",
    "produktivitas rolling-3": "Rata-rata Panen 3 Bulan Terakhir",
    "ndvi": "Kehijauan Daun (NDVI)",
    "lst": "Suhu Permukaan Lahan (LST)",
    "rainfall": "Curah Hujan Bulanan",
    "bulan": "Bulan Kalender",
    "sin_month": "Pola Musim Tanam Awal",
    "sinus bulan": "Pola Musim Tanam Awal",
    "cos_month": "Pola Musim Tanam Tengah",
    "kosinus bulan": "Pola Musim Tanam Tengah",
    "tahun": "Tren Antar-Tahun",
    "kabupaten": "Karakteristik Wilayah",
    "kabupaten/kota": "Karakteristik Wilayah",
}

FORBIDDEN_TERM = "su" + "bak"

COMPACT_SYSTEM_INSTRUCTION = (
    "Anda Asisten Penjelas Data SIPADI Bali untuk pengguna yang masih bingung membaca data di dashboard. "
    "Jawab dalam bahasa Indonesia sehari-hari yang ramah, sederhana, dan mudah dimengerti orang tua maupun penyuluh. "
    "ATURAN WAJIB: "
    "1) Gunakan HANYA angka dari blok FAKTA; dilarang keras mengarang angka, tahun, atau wilayah lain. "
    "2) Tulis jawaban ringkas 2 sampai 4 kalimat pendek (maksimal 90 kata): langsung jawab inti, sebut angka nyata beserta satuannya (ton/ha, ku/ha, C, mm/bulan), lalu jelaskan artinya secara sederhana. "
    "3) Terjemahkan istilah teknis (misalnya NDVI berarti tingkat kehijauan daun, lag-1 berarti panen bulan lalu). "
    "4) Dilarang memakai garis pemisah dashed (-- atau ---), heading markdown (#), atau kata "
    f"'{FORBIDDEN_TERM}'."
)


class ChatReplySchema(BaseModel):
    reply: str = Field(
        ...,
        description="Jawaban Bahasa Indonesia sederhana, padat (maksimal 90 kata), tanpa garis pemisah.",
    )


def _load_faq() -> Dict[str, Any]:
    if FAQ_PATH.exists():
        return json.loads(FAQ_PATH.read_text(encoding="utf-8"))
    return {}


def _sanitize_reply(text: str) -> str:
    cleaned = text.strip()
    # Remove dashed lines/separators and markdown heading/bold clutter
    cleaned = re.sub(r"-{2,}", " ", cleaned)
    cleaned = re.sub(r"[#*_`]+", "", cleaned)
    cleaned = re.sub(r"\s*\n\s*\n+", "\n\n", cleaned)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(re.escape(FORBIDDEN_TERM), "irigasi", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def _human_feature_name(raw_name: str) -> str:
    return HUMAN_FEATURE_LABELS.get(raw_name.strip().lower(), raw_name)


def _mean_safe(values: List[Optional[float]], divisor: float = 1.0, digits: int = 2) -> Optional[float]:
    valid = [float(v) for v in values if v is not None]
    if not valid:
        return None
    return round((sum(valid) / len(valid)) / divisor, digits)


def _harvest_category(avg_yield_ton: Optional[float]) -> str:
    if avg_yield_ton is None:
        return "Waspada"
    if avg_yield_ton >= 6.1:
        return "Tinggi"
    if avg_yield_ton >= 5.5:
        return "Optimal"
    if avg_yield_ton >= 4.8:
        return "Waspada"
    return "Rendah"


def _extract_entities(
    question: str,
    default_region: Optional[str],
    default_year: Optional[int],
    available_years: List[int],
) -> Dict[str, Any]:
    q_low = question.casefold()

    regions_found: List[str] = []
    for rid, rname in BALI_REGIONS.items():
        if re.search(rf"\b{re.escape(rid)}\b", q_low):
            regions_found.append(rid)

    norm_default = _normalize_region(default_region or "tabanan")
    if norm_default not in BALI_REGIONS:
        norm_default = "tabanan"

    years_found = sorted({int(m) for m in re.findall(r"\b(20(?:1[89]|2[0-9]))\b", q_low)})
    valid_years = [y for y in years_found if y in available_years] if available_years else years_found
    future_years = [y for y in years_found if y > (max(available_years) if available_years else 2025)]

    fallback_year = default_year if default_year in available_years else (max(available_years) if available_years else 2025)
    primary_region = regions_found[0] if regions_found else norm_default
    primary_year = valid_years[0] if valid_years else fallback_year

    months_found: List[int] = []
    for m_word, m_num in MONTH_KEYWORD_MAP.items():
        if re.search(rf"\b{re.escape(m_word)}\b", q_low) and m_num not in months_found:
            months_found.append(m_num)

    return {
        "q_low": q_low,
        "regions_found": regions_found,
        "primary_region": primary_region,
        "primary_region_name": BALI_REGIONS.get(primary_region, "Tabanan"),
        "years_found": valid_years,
        "future_years": future_years,
        "primary_year": primary_year,
        "months_found": months_found,
    }


def _classify_intent(entities: Dict[str, Any], active_tab: str) -> str:
    q = entities["q_low"]
    word_count = len(re.findall(r"\w+", q))

    greeting_pattern = r"^(halo|hai|hi|selamat pagi|selamat siang|selamat sore|selamat malam|terima kasih|makasih|ok|oke)\b"
    domain_signals = (
        "padi", "panen", "gabah", "sawah", "ndvi", "lst", "hujan", "rainfall",
        "produktivitas", "ku/ha", "ton/ha", "shap", "ale", "xgboost", "model",
        "random forest", "catboost", "lightgbm", "svr", "lstm",
        "baseline", "tuned", "r2", "r²", "rmse", "mae", "wape", "grafik",
        "peta", "peringkat", "ranking", "wilayah", "kabupaten", "kota", "bali",
        "bulan", "tahun", "kosong", "null", "lag", "status", "prediksi",
        "tinggi", "rendah", "suhu", "daun", "kanopi", "irigasi", "pupuk",
    )
    has_domain_signal = (
        any(sig in q for sig in domain_signals)
        or bool(entities["regions_found"])
        or bool(entities["years_found"])
        or bool(entities["months_found"])
    )

    if word_count <= 5 and re.search(greeting_pattern, q) and not has_domain_signal:
        return "greeting"

    oos_markers = (
        "harga beras", "harga gabah", "harga pasar", "rupiah", "beli beras",
        "subsidi pupuk", "politik", "pemilu", "presiden", "resep", "masak",
        "sepak bola", "saham", "kripto", "bitcoin", "besok hujan", "cuaca besok",
        "minggu depan", "tahun depan", "bulan depan", "ramalan besok",
    )
    if entities["future_years"] or any(marker in q for marker in oos_markers):
        return "out_of_scope"
    if not has_domain_signal and word_count >= 3:
        # Generic off-topic questions without any SIPADI context keywords
        clarification_phrases = ("maksudnya", "arti", "bingung", "jelaskan", "kenapa", "mengapa", "bagaimana", "tolong")
        if not any(p in q for p in clarification_phrases):
            return "out_of_scope"

    model_keywords = (
        "baseline", "tuned", "random forest", "catboost", "lightgbm", "svr", "lstm",
        "akurasi", "r2", "r²", "rmse", "mae", "wape", "error", "tebakan model", "evaluasi model",
    )
    if (
        len(entities["regions_found"]) >= 2
        or len(entities["years_found"]) >= 2
        or any(k in q for k in ("banding", "bedanya", "perbandingan", "dibanding", " vs ", "versus"))
    ):
        # Distinguish "bedanya ku/ha dan ton/ha" or model comparison
        if any(k in q for k in ("ku/ha", "ton/ha", "satuan")):
            return "glossary_direct"
        if any(k in q for k in ("baseline", "tuned", "random forest", "catboost", "lightgbm", "svr", "lstm", "model b", "r2", "r²", "rmse", "mae")):
            return "model_clarification"
        if len(entities["regions_found"]) >= 2 or len(entities["years_found"]) >= 2 or "banding" in q or "dibanding" in q:
            return "comparison"

    # Pure glossary lookup (0 Gemini tokens) when user asks simple definition without asking region/year data
    is_definition_ask = any(k in q for k in ("apa itu", "apa arti", "artinya", "maksudnya", "apa bedanya", "kenapa ada data kosong", "kenapa kosong"))
    mentions_local_data = bool(entities["regions_found"] or entities["years_found"] or entities["months_found"]) or any(
        k in q for k in ("wilayah ini", "daerah ini", "di sini", "tahun ini", "bulan ini")
    )
    if is_definition_ask and not mentions_local_data and active_tab != "xai":
        return "glossary_direct"

    if any(k in q for k in model_keywords):
        return "model_clarification"

    if any(k in q for k in ("shap", "ale", "xai", "faktor penentu", "faktor pengaruh", "paling berpengaruh", "kurva", "lag-1", "lag 1", "rolling", "bulan lalu")):
        return "xai_clarification"

    if any(k in q for k in ("peringkat", "ranking", "juara", "tertinggi", "terendah", "paling tinggi", "paling rendah", "median bali", "se-bali", "seluruh bali")):
        if not entities["months_found"] and "bulan" not in q:
            return "ranking_provinsi"

    if entities["months_found"] or any(k in q for k in ("bulan", "bulanan", "turun", "naik", "puncak", "kosong", "null", "musim", "tren")):
        return "monthly_anomaly"

    if any(k in q for k in ("saran", "solusi", "aksi", "sebaiknya", "mengatasi", "rekomendasi", "irigasi", "pemupukan", "drainase")):
        return "agronomy_action"

    if active_tab == "xai" and any(k in q for k in ("grafik ini", "maksud grafik", "cara baca", "tidak paham", "bingung")):
        return "xai_clarification"
    if active_tab == "trends" and any(k in q for k in ("grafik ini", "maksud grafik", "cara baca", "evaluasi")):
        return "model_clarification"

    return "regional_clarification"


def _summarize_region_year(records: List[DatasetRecord], region_id: str, year: int) -> Dict[str, Any]:
    reg_name = BALI_REGIONS.get(region_id, region_id.title())
    reg_rows = [
        r for r in records
        if r.tahun == year and _normalize_region(r.kabupaten) == region_id
    ]
    reg_rows.sort(key=lambda r: int(r.bulan))
    valid_prod = [r.produktivitas for r in reg_rows if r.produktivitas is not None]
    avg_ton = _mean_safe(valid_prod, divisor=10.0, digits=2)
    avg_ku = _mean_safe(valid_prod, divisor=1.0, digits=2)

    valid_months = [r for r in reg_rows if r.produktivitas is not None]
    best_m = max(valid_months, key=lambda r: float(r.produktivitas or 0)) if valid_months else None
    low_m = min(valid_months, key=lambda r: float(r.produktivitas or 0)) if valid_months else None
    null_months = [MONTH_NAMES_ID[int(r.bulan) - 1] for r in reg_rows if r.produktivitas is None]

    # Compute provincial ranking for the year
    by_kab: Dict[str, List[DatasetRecord]] = {}
    for r in records:
        if r.tahun == year:
            by_kab.setdefault(_normalize_region(r.kabupaten), []).append(r)

    ranking = []
    for kid, rows in by_kab.items():
        vals = [row.produktivitas for row in rows if row.produktivitas is not None]
        y_ton = _mean_safe(vals, divisor=10.0, digits=2)
        ranking.append({
            "regionId": kid,
            "name": BALI_REGIONS.get(kid, rows[0].kabupaten),
            "avg_ton": y_ton,
            "avg_ndvi": _mean_safe([row.ndvi for row in rows], digits=3),
            "avg_lst": _mean_safe([row.lst for row in rows], digits=1),
            "avg_rainfall": _mean_safe([row.rainfall for row in rows], digits=1),
        })
    ranking.sort(key=lambda item: item["avg_ton"] if item["avg_ton"] is not None else -1.0, reverse=True)
    for idx, item in enumerate(ranking):
        item["rank"] = idx + 1

    matched_rank = next((item["rank"] for item in ranking if item["regionId"] == region_id), None)
    valid_yields = [item["avg_ton"] for item in ranking if item["avg_ton"] is not None]
    median_ton = round(float(pd.Series(valid_yields).median()), 2) if valid_yields else None

    return {
        "regionId": region_id,
        "regionName": reg_name,
        "year": year,
        "avg_ton": avg_ton,
        "avg_ku": avg_ku,
        "category": _harvest_category(avg_ton),
        "rank": matched_rank,
        "total_regions": len(ranking) or 9,
        "median_bali_ton": median_ton,
        "avg_ndvi": _mean_safe([r.ndvi for r in reg_rows], digits=3),
        "avg_lst": _mean_safe([r.lst for r in reg_rows], digits=1),
        "avg_rainfall": _mean_safe([r.rainfall for r in reg_rows], digits=1),
        "best_month": {
            "month": MONTH_NAMES_ID[int(best_m.bulan) - 1],
            "ton": round(float(best_m.produktivitas) / 10.0, 2),
            "rain": round(float(best_m.rainfall), 1),
            "lst": round(float(best_m.lst), 1),
            "ndvi": round(float(best_m.ndvi), 3),
        } if best_m else None,
        "low_month": {
            "month": MONTH_NAMES_ID[int(low_m.bulan) - 1],
            "ton": round(float(low_m.produktivitas) / 10.0, 2),
            "rain": round(float(low_m.rainfall), 1),
            "lst": round(float(low_m.lst), 1),
            "ndvi": round(float(low_m.ndvi), 3),
        } if low_m else None,
        "null_months": null_months,
        "rows": reg_rows,
        "ranking": ranking,
    }


def _find_batch_models(db: Session, run: Optional[TrainingRun]) -> Dict[str, Any]:
    if not run:
        return {}
    meta = json.loads(run.metadata_json) if run.metadata_json else {}
    batch_id = meta.get("upload_batch_id")
    candidates = [run]
    if batch_id:
        all_runs = db.query(TrainingRun).all()
        candidates = [
            item for item in all_runs
            if (json.loads(item.metadata_json) if item.metadata_json else {}).get("upload_batch_id") == batch_id
        ] or [run]

    summary: Dict[str, Any] = {}
    for item in candidates:
        item_meta = json.loads(item.metadata_json) if item.metadata_json else {}
        key = item_meta.get("model_key") or item.best_model
        final_m = json.loads(item.final_test_metrics) if item.final_test_metrics else {}
        val_m = json.loads(item.temporal_validation_metrics) if item.temporal_validation_metrics else {}
        metrics = final_m or val_m
        summary[key] = {
            "name": item.best_model,
            "r2": round(float(metrics["r2"]), 4) if metrics.get("r2") is not None else None,
            "rmse": round(float(metrics["rmse"]), 2) if metrics.get("rmse") is not None else None,
            "mae": round(float(metrics["mae"]), 2) if metrics.get("mae") is not None else None,
            "wape_pct": round(float(metrics["wape_pct"]), 2) if metrics.get("wape_pct") is not None else None,
            "scheme": "Uji Akhir 2025" if final_m else "Validasi Temporal",
        }
    return summary


def _build_compact_facts(
    db: Session,
    run: Optional[TrainingRun],
    intent: str,
    entities: Dict[str, Any],
    faq: Dict[str, Any],
) -> Tuple[str, List[Dict[str, str]], List[str], Dict[str, Any]]:
    region_id = entities["primary_region"]
    region_name = entities["primary_region_name"]
    year = entities["primary_year"]

    records: List[DatasetRecord] = []
    if run:
        records = db.query(DatasetRecord).filter(DatasetRecord.run_id == run.id).all()

    citations: List[Dict[str, str]] = []
    followups: List[str] = []
    fact_lines: List[str] = []
    debug_ctx: Dict[str, Any] = {}

    if intent == "comparison":
        reg_list = entities["regions_found"]
        year_list = entities["years_found"]
        pairs: List[Tuple[str, int]] = []
        if len(reg_list) >= 2:
            target_y = year_list[0] if year_list else year
            pairs = [(rid, target_y) for rid in reg_list[:3]]
        elif len(year_list) >= 2:
            pairs = [(region_id, y) for y in year_list[:3]]
        else:
            # Compare selected region with top provincial region in the same year
            s_cur = _summarize_region_year(records, region_id, year)
            top_rid = s_cur["ranking"][0]["regionId"] if s_cur["ranking"] else "badung"
            if top_rid == region_id and len(s_cur["ranking"]) > 1:
                top_rid = s_cur["ranking"][1]["regionId"]
            pairs = [(region_id, year), (top_rid, year)]

        summaries = [_summarize_region_year(records, rid, yr) for rid, yr in pairs]
        debug_ctx["comparisons"] = summaries
        fact_lines.append("PERBANDINGAN DATA AKTUAL:")
        for s in summaries:
            fact_lines.append(
                f"- {s['regionName']} {s['year']}: produktivitas {s['avg_ton']} ton/ha ({s['avg_ku']} ku/ha, kategori {s['category']}, peringkat #{s['rank']}/{s['total_regions']}), NDVI {s['avg_ndvi']}, suhu {s['avg_lst']} C, hujan {s['avg_rainfall']} mm/bulan"
            )
        if len(summaries) >= 2 and summaries[0]["avg_ton"] is not None and summaries[1]["avg_ton"] is not None:
            diff = round(summaries[0]["avg_ton"] - summaries[1]["avg_ton"], 2)
            fact_lines.append(f"- Selisih ({summaries[0]['regionName']} {summaries[0]['year']} dikurangi {summaries[1]['regionName']} {summaries[1]['year']}): {diff:+.2f} ton/ha")

        label_items = ", ".join(f"{s['regionName']} {s['year']}" for s in summaries[:2])
        detail_items = " vs ".join(f"{s['regionName']} {s['avg_ton']} ton/ha" for s in summaries[:2])
        citations.append({"type": "dataset", "label": f"Data Aktual {label_items}", "detail": detail_items})
        followups = [
            f"Apa faktor penentu panen di {summaries[0]['regionName']}?",
            f"Bulan apa panen terbaik di {summaries[0]['regionName']} {summaries[0]['year']}?",
        ]
        return "\n".join(fact_lines), citations, followups, debug_ctx

    # Single-region summary is helpful across most other intents
    summary = _summarize_region_year(records, region_id, year)
    debug_ctx["summary"] = summary

    if intent == "ranking_provinsi":
        top3 = summary["ranking"][:3]
        bot2 = summary["ranking"][-2:] if len(summary["ranking"]) >= 2 else summary["ranking"]
        fact_lines.append(f"PERINGKAT PROVINSI BALI TAHUN {year} (Median Bali: {summary['median_bali_ton']} ton/ha):")
        for item in summary["ranking"]:
            fact_lines.append(
                f"- #{item['rank']} {item['name']}: {item['avg_ton']} ton/ha (NDVI {item['avg_ndvi']}, LST {item['avg_lst']} C, Hujan {item['avg_rainfall']} mm/bln)"
            )
        if top3 and bot2:
            citations.append({
                "type": "dataset",
                "label": f"Peringkat Bali {year}",
                "detail": f"Tertinggi #1 {top3[0]['name']} ({top3[0]['avg_ton']} ton/ha), #{bot2[-1]['rank']} {bot2[-1]['name']} ({bot2[-1]['avg_ton']} ton/ha)",
            })
        followups = [
            f"Bagaimana kondisi rinci {top3[0]['name']} tahun {year}?" if top3 else "Ringkas kondisi wilayah ini",
            f"Kenapa posisi {region_name} berada di peringkat #{summary['rank']}?",
        ]
        return "\n".join(fact_lines), citations, followups, debug_ctx

    if intent == "monthly_anomaly":
        fact_lines.append(f"DATA BULANAN {region_name.upper()} TAHUN {year}:")
        fact_lines.append(f"- Rata-rata tahunan: {summary['avg_ton']} ton/ha ({summary['avg_ku']} ku/ha), kategori {summary['category']}")
        if summary["best_month"]:
            bm = summary["best_month"]
            fact_lines.append(f"- Bulan tertinggi: {bm['month']} ({bm['ton']} ton/ha, hujan {bm['rain']} mm/bln, suhu {bm['lst']} C, NDVI {bm['ndvi']})")
        if summary["low_month"]:
            lm = summary["low_month"]
            fact_lines.append(f"- Bulan terendah: {lm['month']} ({lm['ton']} ton/ha, hujan {lm['rain']} mm/bln, suhu {lm['lst']} C, NDVI {lm['ndvi']})")
        if entities["months_found"]:
            for m_num in entities["months_found"][:2]:
                matched = next((r for r in summary["rows"] if int(r.bulan) == m_num), None)
                m_label = MONTH_NAMES_ID[m_num - 1]
                if matched:
                    prod_txt = f"{round(matched.produktivitas / 10, 2)} ton/ha ({round(matched.produktivitas, 2)} ku/ha)" if matched.produktivitas is not None else "Kosong / NULL (memang belum tercatat di data resmi)"
                    fact_lines.append(
                        f"- Detail {m_label}: produktivitas {prod_txt}, NDVI {round(matched.ndvi, 3)}, LST {round(matched.lst, 1)} C, Hujan {round(matched.rainfall, 1)} mm/bln"
                    )
        if summary["null_months"]:
            fact_lines.append(f"- Bulan tanpa catatan produktivitas (NULL): {', '.join(summary['null_months'])}")
        else:
            fact_lines.append("- Semua 12 bulan pada tahun ini memiliki catatan produktivitas lengkap.")
        if "kosong" in entities["q_low"] or "null" in entities["q_low"]:
            fact_lines.append(f"- Catatan data kosong: {faq.get('glossary', {}).get('null_data', {}).get('answer', '')}")

        citations.append({
            "type": "dataset",
            "label": f"Observasi Bulanan {region_name} {year}",
            "detail": f"Puncak {summary['best_month']['month']} ({summary['best_month']['ton']} ton/ha)" if summary["best_month"] else f"{region_name} {year}",
        })
        followups = [
            f"Saran lapangan untuk {region_name} tahun {year}",
            f"Faktor AI apa yang paling memengaruhi {region_name}?",
        ]
        return "\n".join(fact_lines), citations, followups, debug_ctx

    if intent == "xai_clarification":
        xai_ctx = compute_local_xai_context(run=run, region_name=region_name, year=year)
        debug_ctx["xai"] = xai_ctx
        top_feats = xai_ctx.get("top_shap_features", [])[:4]
        fact_lines.append(f"PENJELASAN AI (SHAP & ALE) UNTUK {region_name.upper()} ({xai_ctx.get('model_name')}):")
        fact_lines.append(f"- Cakupan SHAP: {xai_ctx.get('shap_scope')} (hasil panen bulan lalu = lag-1, rata-rata 3 bulan = rolling-3)")
        for idx, item in enumerate(top_feats, start=1):
            raw_f = item.get("displayName") or item.get("feature") or ""
            human_f = _human_feature_name(raw_f)
            pct = round(float(item.get("importance_pct") or 0), 1)
            fact_lines.append(f"- #{idx} {human_f} ({raw_f}): bobot {pct}% (SHAP {item.get('importance')} ku/ha)")

        # Add compact ALE direction summary if available
        if run:
            meta = json.loads(run.metadata_json) if run.metadata_json else {}
            ale_src = json.loads(run.ale_data) if run.ale_data else {}
            for dist, curves in meta.get("ale_by_region", {}).items():
                if _normalize_region(dist) == region_id:
                    ale_src = curves
                    break
            for feat_key in ("NDVI", "LST", "Rainfall", "Produktivitas_lag1"):
                pts = ale_src.get(feat_key, [])
                if len(pts) >= 2:
                    fact_lines.append(
                        f"- Tren kurva ALE {_human_feature_name(feat_key)}: dari nilai {pts[0]['x']} (efek {pts[0]['y']} ku/ha) ke nilai {pts[-1]['x']} (efek {pts[-1]['y']} ku/ha)"
                    )

        top_label = _human_feature_name(top_feats[0].get("displayName") or top_feats[0].get("feature")) if top_feats else "Faktor Historis & Iklim"
        top_pct = round(float(top_feats[0].get("importance_pct") or 0), 1) if top_feats else 0.0
        citations.append({
            "type": "xai",
            "label": f"Analisis AI Model B ({region_name})",
            "detail": f"Paling dominan: {top_label} ({top_pct}%)" if top_feats else xai_ctx.get("model_name", "Model B"),
        })
        followups = [
            "Apa artinya kehijauan daun (NDVI) bagi tanaman?",
            f"Lebih akurat model Baseline atau Tuned?",
        ]
        return "\n".join(fact_lines), citations, followups, debug_ctx

    if intent == "model_clarification":
        models_map = _find_batch_models(db, run)
        debug_ctx["models"] = models_map
        fact_lines.append("PERBANDINGAN EVALUASI MODEL B (UJI AKHIR 2025 / VALIDASI):")
        for mkey, mval in models_map.items():
            fact_lines.append(
                f"- {mval['name']} ({mval['scheme']}): R2 = {mval['r2']}, RMSE = {mval['rmse']} ku/ha, MAE = {mval['mae']} ku/ha, WAPE = {mval['wape_pct']}%"
            )
        fact_lines.append(f"- Arti sederhana: R2 mendekati 1 berarti pola tebakan makin sesuai kenyataan; RMSE/MAE adalah selisih rata-rata tebakan model dalam satuan ku/ha (10 ku/ha = 1 ton/ha).")

        if models_map:
            first_m = next(iter(models_map.values()))
            citations.append({
                "type": "model",
                "label": "Evaluasi Model B",
                "detail": f"{first_m['name']}: R² {first_m['r2']} • MAE {first_m['mae']} ku/ha",
            })
        followups = [
            f"Faktor apa yang paling memengaruhi tebakan di {region_name}?",
            "Apa bedanya satuan ku/ha dan ton/ha?",
        ]
        return "\n".join(fact_lines), citations, followups, debug_ctx

    # Regional clarification or agronomy action
    agro_ctx = retrieve_agronomy_context(
        region_id=region_id,
        avg_ndvi=summary["avg_ndvi"] or 0.65,
        avg_lst=summary["avg_lst"] or 29.0,
        avg_rainfall=summary["avg_rainfall"] or 165.0,
    )
    debug_ctx["agro"] = agro_ctx

    cached_insight = None
    if run:
        cached_insight = (
            db.query(InsightSummary)
            .filter(
                InsightSummary.run_id == run.id,
                InsightSummary.kabupaten == region_name,
                InsightSummary.tahun == year,
            )
            .first()
        )

    fact_lines.append(f"DATA AKTUAL {region_name.upper()} TAHUN {year}:")
    fact_lines.append(
        f"- Produktivitas: {summary['avg_ton']} ton/ha (setara {summary['avg_ku']} ku/ha), Status: {summary['category']}, Peringkat #{summary['rank']} dari {summary['total_regions']} wilayah Bali (Median Bali: {summary['median_bali_ton']} ton/ha)"
    )
    fact_lines.append(
        f"- Lingkungan rata-rata: NDVI (kehijauan daun) {summary['avg_ndvi']} ({agro_ctx['ndvi_rule'].get('title')}), Suhu permukaan {summary['avg_lst']} C ({agro_ctx['lst_rule'].get('title')}), Curah hujan {summary['avg_rainfall']} mm/bulan ({agro_ctx['rainfall_rule'].get('title')})"
    )
    if summary["best_month"] and summary["low_month"]:
        fact_lines.append(
            f"- Puncak bulanan: {summary['best_month']['month']} ({summary['best_month']['ton']} ton/ha) | Terendah: {summary['low_month']['month']} ({summary['low_month']['ton']} ton/ha)"
        )
    if intent == "agronomy_action" or any(k in entities["q_low"] for k in ("saran", "panas", "hujan", "hijau")):
        fact_lines.append(f"- Profil wilayah: {agro_ctx.get('regional_profile')}")
        fact_lines.append(f"- Panduan NDVI: {agro_ctx['ndvi_rule'].get('knowledge')}")
        fact_lines.append(f"- Panduan Suhu: {agro_ctx['lst_rule'].get('knowledge')}")
        fact_lines.append(f"- Panduan Hujan: {agro_ctx['rainfall_rule'].get('knowledge')}")
    elif cached_insight:
        fact_lines.append(f"- Ringkasan halaman: {cached_insight.headline_summary}")

    citations.append({
        "type": "dataset",
        "label": f"Data Aktual {region_name} {year}",
        "detail": f"{summary['avg_ton']} ton/ha • Peringkat #{summary['rank']}/9 Bali",
    })
    if intent == "agronomy_action":
        citations.append({
            "type": "knowledge",
            "label": "Panduan Agronomi SIPADI",
            "detail": f"{agro_ctx['lst_rule'].get('title')} & {agro_ctx['rainfall_rule'].get('title')}",
        })

    followups = [
        f"Bulan apa panen tertinggi dan terendah di {region_name} {year}?",
        f"Faktor AI apa yang paling menentukan hasil di {region_name}?",
    ]
    return "\n".join(fact_lines), citations, followups, debug_ctx


def _handle_zero_token_shortcut(
    intent: str,
    entities: Dict[str, Any],
    faq: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    if intent == "greeting":
        return {
            "reply": (
                f"Halo! Saya asisten penjelas data SIPADI. Saat ini layar Anda sedang melihat data {entities['primary_region_name']} tahun {entities['primary_year']}. "
                "Jika ada angka, grafik, atau istilah yang membingungkan, silakan ketik pertanyaan Anda di sini."
            ),
            "citations": [],
            "suggestedFollowups": [
                f"Jelaskan kondisi {entities['primary_region_name']} {entities['primary_year']}",
                "Apa bedanya satuan ku/ha dan ton/ha?",
            ],
            "outOfScope": False,
            "model": "local-greeting",
            "fallback": False,
        }

    if intent == "out_of_scope":
        topics = faq.get("scope_topics", [])
        topic_hint = topics[0] if topics else "data hasil panen padi Bali 2018 sampai 2025"
        return {
            "reply": (
                "Maaf, pertanyaan tersebut di luar cakupan data SIPADI. "
                f"Saya hanya dapat menjelaskan {topic_hint}, kondisi daun dan cuaca satelit (NDVI, suhu permukaan, curah hujan), serta penjelasan grafik AI pada dashboard ini."
            ),
            "citations": [],
            "suggestedFollowups": [
                f"Ringkas kondisi {entities['primary_region_name']} {entities['primary_year']}",
                "Daerah mana panen tertinggi di Bali?",
            ],
            "outOfScope": True,
            "model": "guardrail-local",
            "fallback": False,
        }

    if intent == "glossary_direct":
        q = entities["q_low"]
        glossary = faq.get("glossary", {})
        matched_entry = None
        for entry in glossary.values():
            if any(kw in q for kw in entry.get("keywords", [])):
                matched_entry = entry
                break
        if matched_entry:
            return {
                "reply": matched_entry["answer"],
                "citations": [
                    {
                        "type": "knowledge",
                        "label": "Kamus Istilah SIPADI",
                        "detail": matched_entry["title"],
                    }
                ],
                "suggestedFollowups": [
                    f"Bagaimana angka ini di {entities['primary_region_name']} {entities['primary_year']}?",
                    "Faktor apa yang paling memengaruhi panen?",
                ],
                "outOfScope": False,
                "model": "glossary-direct",
                "fallback": False,
            }

    return None


def _build_fallback_reply(
    intent: str,
    entities: Dict[str, Any],
    debug_ctx: Dict[str, Any],
) -> str:
    region_name = entities["primary_region_name"]
    year = entities["primary_year"]

    if intent == "comparison" and debug_ctx.get("comparisons"):
        items = debug_ctx["comparisons"]
        parts = [f"{s['regionName']} ({s['year']}) mencatat {s['avg_ton']} ton/ha ({s['avg_ku']} ku/ha)" for s in items[:2]]
        diff_note = ""
        if len(items) >= 2 and items[0]["avg_ton"] is not None and items[1]["avg_ton"] is not None:
            diff = round(abs(items[0]["avg_ton"] - items[1]["avg_ton"]), 2)
            higher = items[0] if items[0]["avg_ton"] >= items[1]["avg_ton"] else items[1]
            diff_note = f" Selisihnya sekitar {diff:.2f} ton/ha, dengan capaian lebih tinggi di {higher['regionName']} {higher['year']}."
        return "Perbandingan datanya menunjukkan " + " sedangkan ".join(parts) + "." + diff_note

    if intent == "ranking_provinsi" and debug_ctx.get("summary"):
        ranking = debug_ctx["summary"]["ranking"]
        if ranking:
            top1 = ranking[0]
            low1 = ranking[-1]
            return (
                f"Pada tahun {year}, hasil panen tertinggi di Bali berada di {top1['name']} sebesar {top1['avg_ton']} ton/ha, "
                f"sedangkan terendah di {low1['name']} sebesar {low1['avg_ton']} ton/ha. "
                f"Nilai tengah (median) seluruh Bali tahun {year} adalah {debug_ctx['summary']['median_bali_ton']} ton/ha."
            )

    if intent == "model_clarification" and debug_ctx.get("models"):
        parts = [
            f"{m['name']} memperoleh R2 {m['r2']} dengan rata-rata selisih tebakan (MAE) {m['mae']} ku/ha"
            for m in debug_ctx["models"].values()
        ]
        return (
            "Hasil evaluasi model di data uji menunjukkan " + " dan ".join(parts) + ". "
            "Semakin tinggi R2 (mendekati 1) dan semakin kecil MAE, berarti tebakan model semakin mendekati kenyataan di lapangan."
        )

    if intent == "xai_clarification" and debug_ctx.get("xai"):
        feats = debug_ctx["xai"].get("top_shap_features", [])[:3]
        if feats:
            feat_str = ", ".join(
                f"{_human_feature_name(f.get('displayName') or f.get('feature', ''))} ({round(float(f.get('importance_pct') or 0), 1)}%)"
                for f in feats
            )
            return (
                f"Untuk wilayah {region_name}, perkiraan panen AI paling banyak dipengaruhi oleh {feat_str}. "
                "Artinya kondisi panen bulan-bulan sebelumnya serta faktor iklim dan daun menjadi penentu utama besar kecilnya tebakan model."
            )

    if intent == "monthly_anomaly" and debug_ctx.get("summary"):
        s = debug_ctx["summary"]
        bm = s.get("best_month")
        lm = s.get("low_month")
        if bm and lm:
            null_note = (
                f" Terdapat bulan dengan data kosong resmi yaitu {', '.join(s['null_months'])}."
                if s.get("null_months")
                else " Seluruh 12 bulan tercatat lengkap."
            )
            return (
                f"Di {region_name} tahun {year}, panen tertinggi terjadi pada {bm['month']} ({bm['ton']} ton/ha) "
                f"dan terendah pada {lm['month']} ({lm['ton']} ton/ha, curah hujan {lm['rain']} mm/bulan).{null_note}"
            )

    s = debug_ctx.get("summary") or {}
    agro = debug_ctx.get("agro") or {}
    if s.get("avg_ton") is not None:
        return (
            f"Pada tahun {year}, {region_name} mencatat rata-rata panen {s['avg_ton']} ton/ha (setara {s['avg_ku']} ku/ha) "
            f"dengan kategori {s['category']} dan peringkat #{s['rank']} dari {s['total_regions']} wilayah di Bali. "
            f"Kehijauan daun (NDVI) berada di {s['avg_ndvi']}, suhu lahan {s['avg_lst']} °C, dan curah hujan {s['avg_rainfall']} mm/bulan "
            f"({agro.get('rainfall_rule', {}).get('title', 'kondisi terpantau')})."
        )
    return f"Data produktivitas untuk {region_name} tahun {year} belum tersedia secara lengkap pada run aktif."


def _call_gemini_compact(prompt: str, model_name: str, api_key: str) -> Optional[str]:
    if not HAS_GOOGLE_GENAI or not api_key:
        return None

    client = genai.Client(api_key=api_key)
    base_kwargs = {
        "system_instruction": COMPACT_SYSTEM_INSTRUCTION,
        "temperature": 0.2,
        "max_output_tokens": 280,
        "response_mime_type": "application/json",
        "response_schema": ChatReplySchema,
    }

    # First try with thinking_level="MINIMAL" to minimize reasoning tokens on 3.5 Flash-Lite
    try:
        config = types.GenerateContentConfig(
            **base_kwargs,
            thinking_config=types.ThinkingConfig(thinking_level="MINIMAL"),
        )
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=config,
        )
    except Exception as first_exc:
        # Retry once without thinking_config if the model rejects thinking_config
        err_str = str(first_exc).lower()
        if "thinking" in err_str or "invalid_argument" in err_str or "400" in err_str:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(**base_kwargs),
                )
            except Exception as retry_exc:
                print(f"[SIPADI CHAT GEMINI ERROR]: {retry_exc}")
                return None
        else:
            print(f"[SIPADI CHAT GEMINI ERROR]: {first_exc}")
            return None

    raw_text = getattr(response, "text", None)
    if not raw_text:
        return None
    try:
        parsed = ChatReplySchema.model_validate_json(raw_text)
        return _sanitize_reply(parsed.reply)
    except Exception:
        return _sanitize_reply(raw_text)


def build_chat_suggestions(
    region_name: str,
    year: int,
    active_tab: str = "overview",
) -> List[str]:
    tab = (active_tab or "overview").lower()
    if tab == "xai":
        return [
            f"Kenapa Hasil Panen Bulan Lalu paling memengaruhi {region_name}?",
            "Apa arti grafik SHAP dan kurva ALE di halaman ini?",
            f"Apakah suhu lahan {region_name} tahun {year} masih aman?",
            "Apa bedanya satuan ku/ha dan ton/ha?",
        ]
    if tab == "trends":
        return [
            f"Bulan apa panen tertinggi dan terendah di {region_name} {year}?",
            "Bagusan model XGBoost Baseline atau Tuned?",
            "Kenapa ada bulan yang datanya kosong di grafik?",
            "Apa arti angka R² dan MAE pada evaluasi model?",
        ]
    if tab == "comparison":
        return [
            "Lebih akurat model XGBoost Baseline atau Tuned?",
            "Apa arti selisih tebakan (RMSE dan MAE)?",
            f"Bagaimana peringkat {region_name} dibanding wilayah Bali lain {year}?",
            "Faktor apa yang paling menentukan tebakan model?",
        ]
    if tab == "prediction":
        return [
            "Apa arti indeks kehijauan daun (NDVI) saat simulasi?",
            "Kapan suhu permukaan sawah (LST) dianggap terlalu panas?",
            "Kenapa simulasi butuh data curah hujan bulanan?",
            "Apa bedanya satuan ku/ha dan ton/ha?",
        ]
    # Default overview / monitoring terpadu
    return [
        f"Jelaskan kondisi panen {region_name} tahun {year} secara sederhana",
        f"Daerah mana yang paling tinggi dan terendah di Bali {year}?",
        f"Bagaimana perbandingan {region_name} dengan wilayah terbaik {year}?",
        f"Apa saran lapangan untuk kondisi cuaca {region_name} {year}?",
    ]


def answer_clarification_question(
    db: Session,
    run: Optional[TrainingRun],
    message: str,
    region: Optional[str] = None,
    year: Optional[int] = None,
    active_tab: str = "overview",
) -> Dict[str, Any]:
    started = time.perf_counter()
    available_years: List[int] = []
    if run:
        yr_rows = (
            db.query(DatasetRecord.tahun)
            .filter(DatasetRecord.run_id == run.id)
            .distinct()
            .all()
        )
        available_years = sorted(int(r[0]) for r in yr_rows)
    if not available_years:
        available_years = list(range(2018, 2026))

    entities = _extract_entities(
        question=message,
        default_region=region,
        default_year=year,
        available_years=available_years,
    )
    intent = _classify_intent(entities=entities, active_tab=active_tab)
    faq = _load_faq()

    resolved_context = {
        "runId": run.id if run else None,
        "modelName": run.best_model if run else "XGBoost - Model B",
        "regionId": entities["primary_region"],
        "regionName": entities["primary_region_name"],
        "year": entities["primary_year"],
        "activeTab": active_tab,
        "intent": intent,
    }

    # 1. Zero-token local shortcut for greetings, OOS, and simple glossary lookups
    shortcut = _handle_zero_token_shortcut(intent=intent, entities=entities, faq=faq)
    if shortcut is not None:
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "reply": _sanitize_reply(shortcut["reply"]),
            "citations": shortcut["citations"],
            "suggestedFollowups": shortcut["suggestedFollowups"][:2],
            "resolvedContext": resolved_context,
            "outOfScope": shortcut["outOfScope"],
            "aiMeta": {
                "model": shortcut["model"],
                "fallback": shortcut["fallback"],
                "latencyMs": latency_ms,
                "outputTokenCap": 0,
            },
        }

    # 2. Retrieve compact verified facts strictly needed for this intent
    compact_facts, citations, followups, debug_ctx = _build_compact_facts(
        db=db,
        run=run,
        intent=intent,
        entities=entities,
        faq=faq,
    )

    compact_prompt = (
        f"PERTANYAAN PENGGUNA (Konteks tab={active_tab}): {message}\n\n"
        f"FAKTA TERVERIFIKASI:\n{compact_facts}\n\n"
        "Berikan penjelasan sederhana yang langsung menjawab kebingungan pengguna dalam maksimal 90 kata."
    )

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"

    ai_reply = _call_gemini_compact(prompt=compact_prompt, model_name=gemini_model, api_key=api_key)
    used_fallback = False
    model_used = gemini_model
    if not ai_reply:
        ai_reply = _sanitize_reply(_build_fallback_reply(intent=intent, entities=entities, debug_ctx=debug_ctx))
        used_fallback = True
        model_used = "deterministic-fallback"

    latency_ms = int((time.perf_counter() - started) * 1000)
    return {
        "reply": ai_reply,
        "citations": citations[:3],
        "suggestedFollowups": followups[:2],
        "resolvedContext": resolved_context,
        "outOfScope": False,
        "aiMeta": {
            "model": model_used,
            "fallback": used_fallback,
            "latencyMs": latency_ms,
            "outputTokenCap": 280 if not used_fallback else 0,
        },
    }
