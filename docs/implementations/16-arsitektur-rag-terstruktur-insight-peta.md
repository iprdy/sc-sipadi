# Implementasi 16 — Arsitektur Structured RAG & Database Caching untuk Halaman Insight & Peta

Dokumen ini merancang arsitektur integrasi kecerdasan buatan (**Data-Grounded Structured RAG + Persistent Database Cache**) pada halaman **Insight & Peta** ([`InsightPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/InsightPage.tsx)), sehingga AI menghasilkan ringkasan eksekutif dan 4 pilar kesimpulan secara kontekstual tanpa antarmuka chatbot, lalu menyimpannya di database agar tidak perlu memanggil ulang LLM untuk kombinasi wilayah dan tahun yang sama.

---

## 1. Latar Belakang & Evolusi ke Model B

Sebelum arsitektur RAG ini diterapkan:
- Kartu **Sintesis Status Panen Wilayah** dan 4 kartu pilar **KESIMPULAN SECARA KESELURUHAN** pada [`InsightPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/InsightPage.tsx) hanya memakai template statis.
- Pada integrasi awal (sebelum Model B), backend menghitung nilai SHAP lokal 3 fitur (`NDVI`, `LST`, `Rainfall`) langsung saat permintaan datang memakai `shap.TreeExplainer`.

Setelah penggabungan dengan arsitektur **Model B** ([`ml_engine.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/ml_engine.py)):
1. AI tetap bekerja secara otomatis (*headless*) di backend menggunakan format JSON terstruktur (`InsightSynthesisSchema`).
2. Seluruh angka statistik bersumber 100% dari database (`DatasetRecord`) dan metadata hasil evaluasi Model B (`TrainingRun`), sehingga AI **tidak berhalusinasi angka**.
3. Konteks XAI kini langsung membaca hasil **Model B** (`XGBoost Baseline - Model B` maupun `XGBoost Tuned - Model B`) yang mencakup 10 fitur (termasuk fitur temporal *lag-1*, *rolling-3*, dan siklik bulan), metrik evaluasi *Final Test 2025*, serta rata-rata prediksi *out-of-fold* 2025 untuk wilayah terkait.
4. Narasi disimpan permanen per `(run_id, kabupaten, tahun)`, sehingga pemilihan model yang berbeda (Baseline vs Tuned) maupun wilayah/tahun yang berbeda memiliki cache dan analisisnya masing-masing.

---

## 2. Arsitektur Alur Kerja (Cache-First + Structured RAG Model B)

```mermaid
flowchart TD
    A["Request GET /api/insight/data (run_id, region, year)"] --> B["Pilih TrainingRun aktif via _select_training_run (Baseline / Tuned)"]
    B --> C{"Cek Cache di tabel insight_summaries (run_id, kabupaten, tahun)"}
    C -- "Cache Hit" --> H["Kembalikan ringkasan & 4 pilar langsung dari Database"]
    C -- "Cache Miss" --> D["Retrieval 1: Query Statistik, Ranking Provinsi & Observasi Bulanan (DatasetRecord)"]
    D --> E["Retrieval 2: Ekstrak shap_by_region (OOF 2025), final_test_metrics & prediksi 2025 Model B (metadata_json)"]
    E --> F["Retrieval 3: Ambil Aturan Agronomi Padi Relevan (agronomy_rules.json)"]
    F --> G["Panggil Gemini 3.5 Flash-Lite dengan Structured JSON Schema"]
    G -- "Sukses" --> I["Simpan hasil JSON ke tabel insight_summaries per run_id"]
    I --> H
    G -- "API Key Kosong / Offline / Limit" --> J["Fallback Template Deterministik Berbasis Angka Real & SHAP Model B (tanpa cache DB)"]
    J --> K["Render Card Executive Summary, 4 Pilar & Peta GeoJSON di InsightPage.tsx"]
    H --> K
```

---

## 3. Rancangan Skema Database (`backend/models.py`)

Tambahkan model tabel `InsightSummary` pada [`backend/models.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py) dengan relasi *cascade* ke [`TrainingRun`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py#L19-L36):

```python
from sqlalchemy import UniqueConstraint

class InsightSummary(Base):
    __tablename__ = "insight_summaries"
    __table_args__ = (
        UniqueConstraint("run_id", "kabupaten", "tahun", name="uq_insight_run_region_year"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    run_id = Column(String(64), ForeignKey("training_runs.id", ondelete="CASCADE"), index=True, nullable=False)
    kabupaten = Column(String(100), index=True, nullable=False)
    tahun = Column(Integer, index=True, nullable=False)

    # Konten Card Executive Summary
    headline_summary = Column(Text, nullable=False)
    harvest_category_note = Column(Text, nullable=False)

    # Konten 4 Pilar Card Kesimpulan Secara Keseluruhan
    evaluasi_panen = Column(Text, nullable=False)
    kondisi_biofisik = Column(Text, nullable=False)
    validasi_xai = Column(Text, nullable=False)
    aksi_lapangan = Column(Text, nullable=False)

    # Metadata Audit & Cache
    generated_by = Column(String(80), nullable=False, default="gemini-3.5-flash-lite")  # Contoh: "gemini-3.5-flash-lite" / "template-fallback"
    created_at = Column(DateTime, default=datetime.utcnow)

    run = relationship("TrainingRun")
```

### Keuntungan Pengikatan ke `run_id`:
- **Otomatis Invalidasi Saat Dataset Baru & Terpisah per Model (Baseline vs Tuned):** Ketika admin mengunggah file CSV/Excel baru melalui [`AdminPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/AdminPage.tsx), backend melatih `XGBoost Baseline - Model B` dan `XGBoost Tuned - Model B` dengan `run_id` masing-masing. Cache insight otomatis terikat ke `run_id` terpilih sehingga narasi antara model Baseline dan Tuned tidak saling menimpa.
- **Kapasitas Maksimal Terkendali:** Untuk 9 kabupaten/kota $\times$ 8 tahun (2018–2025), maksimal tersimpan 72 baris per `run_id` (atau 144 baris untuk sepasang Baseline + Tuned dalam 1 batch upload). Setelah satu wilayah-tahun dibuka sekali, akses oleh seluruh pengguna langsung menjadi *Cache Hit*.

---

## 4. Rancangan Knowledge Base RAG Agronomi

Agar analisis AI relevan dengan kondisi lahan sawah Bali dan indikator satelit SIPADI, direktori [`backend/knowledge/agronomy_rules.json`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/knowledge/agronomy_rules.json) menyediakan aturan agronomis berbasis ambang batas fitur (*rule-grounded knowledge chunks*) sesuai fungsi `retrieve_agronomy_context()` di [`backend/rag_engine.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/rag_engine.py):

| Kategori Konteks | Ambang Batas Retrieval Aktual | Pengetahuan yang Disuntikkan ke Prompt |
|---|---|---|
| **Vegetasi Kanopi (NDVI)** | `low` (`< 0.58`) vs `optimal` (`0.58–0.72`) vs `saturation` (`> 0.72`) | Interpretasi indeks klorofil fase vegetatif/primordia, titik saturasi kanopi (> 0.72), serta rekomendasi pemupukan N/NPK berimbang. |
| **Stres Termal (LST)** | `cool` (`< 29.0°C`) vs `optimal` (`29.0–32.0°C`) vs `heat_stress` (`> 32.0°C`) | Risiko cekaman panas terhadap pengisian bulir di atas 32.0°C dan strategi pengairan terputus (*intermittent irrigation*). |
| **Hidrologi (Rainfall)** | `deficit` (`< 125 mm/bulan`) vs `adequate` (`125–210 mm/bulan`) vs `excess` (`> 210 mm/bulan`) | Pengaturan giliran air irigasi saat defisit air, serta inspeksi drainase tersier & pencegahan penyakit blas/jamur saat curah hujan bulanan tinggi. |
| **Profil Wilayah Bali** | 9 kabupaten/kota (`regional_profiles`) | Karakteristik agroekologi spesifik masing-masing kabupaten/kota di Bali (sentra dataran rendah irigasi teknis vs dataran tinggi/lereng). |

Backend melakukan *context retrieval* secara deterministik berdasarkan nilai rata-rata terukur kabupaten tersebut pada tahun dan `run_id` terpilih.

---

## 5. Kontrak JSON Terstruktur & Integrasi API

### 5.1 Payload Konteks ke LLM & Skema Output Terstruktur
Ketika terjadi *Cache Miss*, backend mengirim 3 kelompok data faktual ke Gemini:
1. **DATA AKTUAL WILAYAH** (`DatasetRecord` untuk `(run_id, kabupaten, tahun)`):
   - Produktivitas rata-rata (`ton/ha`), kategori panen (`Optimal`, `Tinggi`, `Waspada`, `Rendah`), peringkat provinsi (`#rank` dari 9 kabupaten/kota), median provinsi, daftar 3 besar wilayah Bali tahun tersebut, jumlah observasi bulanan, rata-rata `NDVI`, `LST` (°C), `Rainfall` (mm), serta bulan produktivitas tertinggi dan terendah.
2. **HASIL MODEL MACHINE LEARNING & XAI MODEL B** (`compute_local_xai_context` dari `TrainingRun`):
   - Nama model aktif (`XGBoost Baseline - Model B` atau `XGBoost Tuned - Model B`), metrik evaluasi (`r2_score`, `rmse_ku_ha`, `mae_ku_ha` dari `final_test_metrics`, atau fallback ke `temporal_validation_metrics`), rata-rata prediksi uji 2025 (`predicted_ton_ha` dari `final_test_predictions` jika tahun `2025`), `shap_scope` (`rolling_origin_2025_oof` atau fallback `global_training_run`), dan 5 fitur SHAP teratas (`fitur`, `mean_abs_shap_ku_ha`, `bobot_persen`) termasuk fitur temporal `Produktivitas_lag1` & `Produktivitas_roll3_lag1`.
3. **KONTEKS PENGETAHUAN AGRONOMI** (`retrieve_agronomy_context` dari `agronomy_rules.json`):
   - Profil agroekologi wilayah serta aturan aktif untuk NDVI, LST, dan curah hujan.

LLM dipaksa menghasilkan JSON terstruktur dengan skema berikut:

```json
{
  "headlineSummary": "Ringkasan 1-2 kalimat eksekutif yang memuat angka produktivitas, status kategori, dan faktor penentu utama wilayah pada tahun terpilih.",
  "harvestCategoryNote": "Catatan komparatif terhadap median provinsi Bali dan kondisi umum wilayah.",
  "conclusion": {
    "evaluasiPanen": "Analisis capaian produktivitas wilayah, peringkat provinsi, dan fluktuasi bulanan (Jan-Des).",
    "kondisiBiofisik": "Analisis sinergi NDVI, suhu permukaan LST, dan curah hujan berdasarkan data observasi aktual.",
    "validasiXai": "Penjelasan penalaran model terbaik berdasarkan kontribusi SHAP Model B (termasuk fitur lingkungan dan lag temporal).",
    "aksiLapangan": "Rekomendasi teknis konkret untuk petani/petugas lapangan terkait pengairan, pemupukan, atau adaptasi suhu."
  }
}
```

### 5.2 Spesifikasi Model & Integrasi SDK (`google-genai`)
Integrasi menggunakan SDK resmi Google Gemini (**`google-genai`**) dengan model **`gemini-3.5-flash-lite`** yang mendukung penuh *Structured Outputs* pada **Free Tier** Google AI Studio, memiliki latensi rendah, dan efisien untuk *pre-warming* maupun *lazy caching*:

```python
from google import genai
from google.genai import types
from pydantic import BaseModel

class ConclusionSchema(BaseModel):
    evaluasiPanen: str
    kondisiBiofisik: str
    validasiXai: str
    aksiLapangan: str

class InsightSynthesisSchema(BaseModel):
    headlineSummary: str
    harvestCategoryNote: str
    conclusion: ConclusionSchema

client = genai.Client()  # Membaca GEMINI_API_KEY dari environment
response = client.models.generate_content(
    model="gemini-3.5-flash-lite",
    contents=grounded_prompt,
    config=types.GenerateContentConfig(
        temperature=0.25,
        response_mime_type="application/json",
        response_schema=InsightSynthesisSchema,
    ),
)
```

### 5.3 Pembaruan Kontrak Frontend ([`src/types/index.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/types/index.ts))
Interface `InsightData` kini menggabungkan metadata run Model B (`runId`, `modelKey`, `averages`), data peta (`regionalRanking: RegencyMapMetric[]`, `monthlyObservations: MonthlyObservation[]`), dan hasil sintesis RAG (`headlineSummary`, `harvestCategory`, `harvestCategoryNote`, `keyDrivers`, `conclusion: InsightConclusion | null`, `aiMeta`):

```typescript
export interface InsightConclusion {
  evaluasiPanen: string;
  kondisiBiofisik: string;
  validasiXai: string;
  aksiLapangan: string;
}

export interface InsightData {
  regionId: RegionId;
  year: number;
  runId?: string | null;
  modelKey?: ModelKey | null;
  regionName: string;
  observationCount: number;
  productivityObservationCount: number;
  averages: {
    productivityTonHa: number | null;
    ndvi: number | null;
    lst: number | null;
    rainfall: number | null;
  };
  headlineSummary: string;
  harvestCategory: 'Optimal' | 'Tinggi' | 'Waspada' | 'Rendah';
  harvestCategoryNote: string;
  keyDrivers: {
    title: string;
    feature: string;
    impact: string;
    direction: 'positive' | 'negative';
  }[];
  regionalRanking: RegencyMapMetric[];
  monthlyObservations: MonthlyObservation[];
  conclusion: InsightConclusion | null;
  aiMeta: {
    cached: boolean;
    generatedBy: string;
    generatedAt?: string | null;
  };
}
```

Pada [`InsightPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/InsightPage.tsx), halaman tersambung ke `useModelRun()` dan memanggil `apiService.getRunInsight(selectedRunId, selectedRegion, selectedYear)` sehingga narasi, ranking peta, dan penjelasan XAI otomatis mengikuti model aktif (**Baseline** atau **Tuned**).

---

## 6. Cara Kerja RAG Kita & Strategi Ketahanan (*Fallback*)

### 6.1 Langkah Eksekusi End-to-End ([`backend/rag_engine.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/rag_engine.py))
1. **Cache-First Check (`get_or_create_insight_synthesis`):** Saat user membuka halaman **Insight & Peta** (`GET /api/insight/data?run_id=...&region=...&year=...`), backend memilih `TrainingRun` sesuai `run_id` dan mengecek tabel `insight_summaries` berdasarkan `(run_id, kabupaten, tahun)`. Jika ditemukan (*Cache Hit*), hasilnya langsung dikembalikan instan tanpa memanggil Gemini API.
2. **Retrieval Konteks Kuantitatif & XAI Model B (`compute_local_xai_context`):** Jika *Cache Miss*, backend mengambil rata-rata aktual (`ton/ha`, `NDVI`, `LST`, `Rainfall`), peringkat provinsi, dan bulan tertinggi/terendah dari `DatasetRecord` pada `run_id` tersebut. Selanjutnya fungsi `compute_local_xai_context` membaca metrik `final_test_metrics` (fallback `temporal_validation_metrics`), rata-rata prediksi OOF 2025 wilayah (`final_test_predictions`), serta 5 fitur SHAP teratas (`shap_by_region` OOF 2025 atau fallback `shap_data` global) langsung dari `TrainingRun.metadata_json` — tidak lagi menghitung `shap.TreeExplainer` 3 fitur saat runtime.
3. **Retrieval Pengetahuan Agronomi (`retrieve_agronomy_context`):** Backend mencocokkan kondisi terukur wilayah ke korpus [`backend/knowledge/agronomy_rules.json`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/knowledge/agronomy_rules.json) (aturan ambang batas NDVI, suhu LST, curah hujan, serta profil kabupaten).
4. **Generation Terstruktur (`_synthesize_with_gemini`):** Seluruh angka aktual wilayah, metrik & SHAP Model B, serta konteks agronomi digabungkan menjadi prompt terikat fakta (*data-grounded*) lalu dikirim ke **`gemini-3.5-flash-lite`** via `google-genai` dengan `temperature=0.25` dan `response_schema=InsightSynthesisSchema`.
5. **Persist ke Database & Regenerate Admin:** Output JSON valid langsung disimpan ke tabel `insight_summaries` per `run_id`. Admin juga memiliki endpoint `POST /api/admin/insight/regenerate` (`run_id`, `region`, `year`) untuk memaksa pembaruan narasi bila diperlukan.

### 6.2 Mekanisme Cadangan & Penanganan Error
1. **Lapis 1 — Backend Hidup, tetapi `GEMINI_API_KEY` Kosong / Kuota Habis / Offline (`build_deterministic_fallback`):**
   - Seluruh angka statistik, peringkat, catatan bulanan Jan–Des, dan nilai SHAP Model B tetap **100% real dari database & metadata TrainingRun**.
   - Kalimat pada ringkasan dan 4 pilar disusun secara deterministik oleh backend dari angka real + SHAP Model B + aturan `agronomy_rules.json` (`aiMeta.generatedBy = "template-fallback"`).
   - Hasil fallback ini **tidak disimpan ke cache permanen** (`insight_summaries`), sehingga saat `GEMINI_API_KEY` valid dan Gemini merespons normal, hasilnya otomatis di-generate dan di-cache pada kunjungan berikutnya.
2. **Penanganan Saat Server Backend Offline (`src/services/apiService.ts`):**
   - Pasca penggabungan arsitektur Model B, `apiService.getRunInsight` tidak lagi menyamarkan error jaringan dengan data tiruan (`getMockInsightData`), melainkan meneruskan pesan error agar [`InsightPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/InsightPage.tsx) menampilkan status gagal memuat secara jujur dan menghindari data statistik palsu.

---

## 7. Status Implementasi (Selesai & Terintegrasi Model B)

- [x] **Fase 1: Skema Database, Dependencies & Knowledge Base**
  - Tabel `InsightSummary` ([`backend/models.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py)) dan migrasi [`20261117_02_insight_summaries.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/migrations/versions/20261117_02_insight_summaries.py), paket `google-genai` + `pydantic` di [`backend/requirements.txt`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/requirements.txt), serta `GEMINI_API_KEY` & `GEMINI_MODEL=gemini-3.5-flash-lite` di [`backend/.env`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/.env).
  - Korpus aturan agronomi padi di [`backend/knowledge/agronomy_rules.json`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/knowledge/agronomy_rules.json).
- [x] **Fase 2: Pipeline Retrieval Model B + Structured Gemini Synthesis**
  - [`backend/rag_engine.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/rag_engine.py) diperbarui untuk membaca `shap_by_region` (10 fitur Model B termasuk lag temporal), `final_test_metrics`, dan `final_test_predictions` dari `TrainingRun`.
  - Terhubung ke `GET /api/insight/data` dan `POST /api/admin/insight/regenerate` di [`backend/main.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/main.py) dengan logika *cache-first* (`insight_summaries`) dan *deterministic fallback*.
- [x] **Fase 3: Integrasi Frontend `InsightPage` & `InteractiveFieldMap`**
  - Memperbarui [`src/types/index.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/types/index.ts), [`src/services/apiService.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/services/apiService.ts), [`src/pages/InsightPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/InsightPage.tsx) (`useModelRun()`), dan [`src/components/common/InteractiveFieldMap.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/components/common/InteractiveFieldMap.tsx) agar aman terhadap nilai `null` dan sinkron dengan pemilih model Baseline/Tuned.
