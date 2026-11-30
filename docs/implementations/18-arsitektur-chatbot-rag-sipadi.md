# Implementasi 18 — Arsitektur Chatbot RAG Penjelas Data SIPADI (Stateless & Hemat Token)

Dokumen ini merancang **Asisten Penjelas Data (Chatbot RAG)** yang bersifat **pendamping (*on-demand clarification*)**: chatbot **hanya digunakan ketika pengguna masih bingung** membaca angka, istilah, peta, tren, atau hasil analisis AI yang sudah ditampilkan di dashboard (terutama pada [`UnifiedMonitoringPage.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/pages/UnifiedMonitoringPage.tsx)).

Seluruh arsitektur dirancang **tanpa session/riwayat chat (*stateless*)**, mengutamakan penjelasan bahasa awam yang **mudah dimengerti semua kalangan termasuk orang tua**, **bebas gaya `dashed` pada pesan maupun tampilan**, serta **dioptimalkan hemat token** untuk model **`gemini-3.5-flash-lite`**.

---

## 1. Prinsip Desain & Cakupan Data Terverifikasi

### 1.1 Empat Prinsip Utama
1. **Tanpa Session & Tanpa Riwayat Chat (*Stateless Single-Turn*):**
   - Tidak ada `session_id`, tidak ada penyimpanan riwayat ke database maupun `sessionStorage`, dan tidak mengirim tumpukan array `history` antar-percakapan ke LLM.
   - Setiap pertanyaan berdiri sendiri dan langsung membaca **konteks layar aktif** yang sedang dilihat pengguna (`run_id`, `region`, `year`, dan `active_tab`).
   - Karena tidak menambah tabel database, **tidak diperlukan migrasi Alembic baru** dan startup schema verifier pada [`backend/main.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/main.py#L120-L250) tetap aman tanpa modifikasi skema.
2. **Penjelas Saat Pengguna Bingung (*Clarification-First*):**
   - Dashboard utama tetap menjadi pusat penyajian data. Asisten chat membantu menjawab kebingungan seperti *"Kenapa produktivitas bulan ini turun?"*, *"Apa maksud suhu 32°C pada grafik?"*, *"Maksudnya Hasil Panen Bulan Lalu di grafik AI itu apa?"*, atau membandingkan angka antar-kabupaten.
3. **Bahasa Awam yang Mudah Dimengerti:**
   - Jargon statistik dan satelit otomatis diterjemahkan menjadi bahasa sehari-hari yang jelas, hangat, dan langsung pada intinya, dengan ukuran huruf nyaman (`14px–15px`).
4. **Hemat Token Output & Input (`gemini-3.5-flash-lite`):**
   - Jawaban dibatasi singkat dan padat (`max_output_tokens = 280`, *thinking budget* diminimalkan ke `0`), serta metadata sitasi/tombol lanjutan dibentuk secara deterministik di Python agar kuota token Gemini tidak terbuang.

### 1.2 Sumber Data Terverifikasi SIPADI (Anti-Halusinasi)
Seluruh jawaban hanya boleh bersumber dari data internal SIPADI berikut:

1. **Observasi Master Dataset (`DatasetRecord` di [`backend/models.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py#L71-L127))**:
   - 864 baris data bulanan per `run_id` untuk **9 kabupaten/kota Bali** (Badung, Bangli, Buleleng, Gianyar, Jembrana, Karangasem, Klungkung, Tabanan, Denpasar), **tahun 2018–2025**, dan **bulan 1–12** (`produktivitas` dalam `ku/ha` di mana `10 ku/ha = 1 ton/ha`, `luas_panen_ha`, `produksi_ton`, `ndvi`, `lst`, `rainfall`, `status_lst`, serta 17 baris `produktivitas = NULL` yang dipertahankan apa adanya).
2. **Evaluasi & XAI Model B (`TrainingRun` di [`backend/models.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py#L31-L69))**:
   - Pasangan model `XGBoost Baseline - Model B` (`xgboost_baseline`) dan `XGBoost Tuned - Model B` (`xgboost_tuned`), meliputi `temporal_validation_metrics`, `final_test_metrics`, `shap_data` (10 fitur global), `ale_data` (5 fitur numerik/lag), serta `metadata_json` (`shap_by_region` OOF 2025, `ale_by_region`, `final_test_predictions` 2025).
3. **Ringkasan Wilayah Ter-cache (`InsightSummary` di [`backend/models.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/models.py#L129-L159))**:
   - Narasi ringkasan dan 4 pilar kesimpulan yang sudah terbentuk per `(run_id, kabupaten, tahun)`.
4. **Basis Pengetahuan Agronomi & Glosarium Awam**:
   - [`backend/knowledge/agronomy_rules.json`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/knowledge/agronomy_rules.json) (ambang NDVI, LST, curah hujan bulanan `< 125` / `125–210` / `> 210 mm/bulan`, serta `regional_profiles` 9 kabupaten/kota).
   - `backend/knowledge/chatbot_faq.json` *(baru)*: kamus penjelasan sederhana untuk istilah yang sering membingungkan pengguna (NDVI, LST, `ku/ha` vs `ton/ha`, SHAP, ALE, lag-1, rolling-3, R²/RMSE/MAE, serta arti data kosong `NULL`).

---

## 2. Arsitektur Hybrid Stateless RAG

Karena pertanyaan klarifikasi pengguna mayoritas merujuk pada angka aktual, perbandingan wilayah/tahun, atau pembacaan grafik di layar, SIPADI memakai **Hybrid Stateless RAG** (Deterministic SQL & Metadata Retriever + Knowledge Rules + Synthesizer LLM ringan) tanpa dependency vector DB tambahan.

```mermaid
flowchart TD
    A["Pertanyaan Pengguna + Konteks Layar Aktif (run_id, region, year, active_tab)"] --> B["Validasi Input & Rate Limit (/api/chat/ask)"]
    B --> C["Intent & Entity Router (Stateless, backend/chat_rag.py)"]
    C -- "Sapaan / Di Luar Topik SIPADI" --> Z["Respons Langsung Tanpa Panggil Gemini (0 Token LLM)"]
    C -- "Butuh Penjelasan Data / Grafik / Istilah" --> D["Targeted Retriever (Hanya Ambil Fakta Seperlunya)"]
    D --> D1["DatasetRecord: Agregat / Ranking / Puncak-Lembah Bulan"]
    D --> D2["TrainingRun: Metrik Model B & Top-4 SHAP / Ringkasan ALE"]
    D --> D3["InsightSummary + agronomy_rules.json + chatbot_faq.json"]
    D1 --> E["Compact Grounded Prompt Builder (<= 450 Token Input)"]
    D2 --> E
    D3 --> E
    E --> F{"Gemini 3.5 Flash-Lite (max_output_tokens=280, thinking_level=MINIMAL)"}
    F -- "Sukses" --> G["Ambil reply + Lampirkan Sitasi & Chip Lanjutan Deterministik Python"]
    F -- "API Key Kosong / Kuota Habis / Timeout" --> H["Deterministic Fallback Builder (Angka Real + Penjelasan Sederhana)"]
    G --> I["Render Bubble Pesan Solid (Tanpa Dashed) di SipadiChatWidget.tsx"]
    H --> I
    Z --> I
```

---

## 3. Intent Router & Strategi Penjelasan Mudah Dimengerti (`backend/chat_rag.py`)

Modul `backend/chat_rag.py` mengekstrak entitas langsung dari kalimat pertanyaan (`kabupaten/kota`, `tahun 2018–2025`, `bulan`, atau nama fitur/model). Jika pengguna tidak menyebut wilayah/tahun (misalnya bertanya *"Kenapa bulan ini turun?"* atau *"Apa arti grafik ini?"*), router otomatis mengambilnya dari **konteks filter yang sedang dibuka di layar** (`region`, `year`, `run_id`, `active_tab`).

### 3.1 Delapan Kategori Pertanyaan Klarifikasi

| Kategori Intent | Contoh Kebingungan Pengguna | Fakta Ringkas yang Diambil (Hemat Token) |
|---|---|---|
| `regional_clarification` | *"Maksud status Tinggi di kartu atas itu bagaimana?"*, *"Ringkas kondisi Klungkung 2024"* | Angka rata-rata `ton/ha` & `ku/ha`, peringkat dari 9 wilayah, median Bali, serta status NDVI/LST/hujan wilayah aktif. |
| `comparison` | *"Bedanya Tabanan sama Badung tahun 2024 apa?"*, *"Bandingkan tahun 2023 dan 2025"* | Hanya ringkasan metrik 2 wilayah atau 2 tahun yang diminta beserta selisih angka nyatanya. |
| `ranking_provinsi` | *"Daerah mana yang paling tinggi dan paling rendah 2024?"* | Urutan ringkas peringkat 9 kabupaten/kota pada tahun aktif (`nama`, `ton/ha`, `kategori`). |
| `monthly_anomaly` | *"Kenapa bulan Agustus turun?"*, *"Kenapa ada bulan yang datanya kosong?"* | Bulan puncak & terendah, angka produktivitas + cuaca pada bulan yang ditanyakan, serta catatan jika ada bulan `NULL`. |
| `xai_clarification` | *"Apa maksud Hasil Panen Bulan Lalu di grafik AI?"*, *"Cara baca grafik kurva suhu itu gimana?"* | Top-4 fitur SHAP wilayah/global (`TrainingRun`) dan ringkasan tren kurva ALE dalam bahasa awam (selaras [`featureLabels.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/utils/featureLabels.ts)). |
| `model_clarification` | *"Bagusan model Baseline atau Tuned?"*, *"Maksud R² 0.91 dan RMSE itu apa?"* | Metrik evaluasi `xgboost_baseline` vs `xgboost_tuned` beserta terjemahan arti praktis tingkat kesalahannya. |
| `agronomy_action` | *"Kalau suhu sawah di atas 32°C sebaiknya gimana?"*, *"Saran untuk wilayah ini?"* | Aturan aktif dari [`agronomy_rules.json`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/knowledge/agronomy_rules.json) dan profil wilayah terkait. |
| `glossary_or_oos` | *"Apa bedanya ku/ha dan ton/ha?"* / *"Berapa harga gabah hari ini?"* | Glosarium dari `chatbot_faq.json` (bahkan pertanyaan definisi murni bisa dijawab instan tanpa LLM) atau penolakan sopan jika di luar data SIPADI. |

### 3.2 Standar Bahasa Mudah Dimengerti & Bebas Jargon Kaku
Prompt dan fallback menerapkan **pola 3 bagian singkat** agar langsung menjawab kebingungan pengguna:
1. **Jawaban Inti (1 kalimat langsung):** Menjawab pertanyaan tanpa basa-basi.
2. **Angka Pendukung & Fakta Nyata (1–2 kalimat / maks 3 poin):** Menyebut angka dari data dengan satuan jelas (misalnya *"6,25 ton per hektare, setara 62,5 kuintal per hektare"*).
3. **Arti Sederhananya (1 kalimat):** Menerjemahkan dampaknya ke bahasa sehari-hari.

Contoh penerjemahan otomatis istilah yang wajib diterapkan oleh prompt dan `chatbot_faq.json`:
- `NDVI` $\rightarrow$ **tingkat kehijauan dan kerapatan daun padi** (semakin mendekati 0,7 berarti tanaman semakin lebat dan sehat).
- `LST` $\rightarrow$ **suhu permukaan lahan sawah** (di atas 32°C menandakan lahan mulai terasa terlalu panas bagi pengisian bulir).
- `Produktivitas lag-1` $\rightarrow$ **hasil panen 1 bulan sebelumnya** (menggambarkan kondisi tanaman dari bulan lalu yang masih memengaruhi bulan ini).
- `SHAP` $\rightarrow$ **seberapa besar suatu faktor mendorong perkiraan panen naik atau turun**.
- `RMSE / MAE` $\rightarrow$ **rata-rata jarak selisih tebakan model dibanding hasil panen sebenarnya**.

---

## 4. Optimasi Token Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`)

Untuk memastikan konsumsi token input maupun output pada **`gemini-3.5-flash-lite`** tetap sangat rendah dan kuota Free Tier awet, diterapkan 6 mekanisme berikut:

### 4.1 Penghematan Token Input (~300–450 Token per Permintaan)
1. **0 Token Riwayat (*Stateless*):** Tidak menyisipkan percakapan sebelumnya ke prompt.
2. **Targeted Context Pruning:** Retriever hanya memasukkan baris/metrik yang sesuai `intent`. Data 864 baris maupun kurva ALE mentah **tidak pernah** dikirim utuh; cukup ringkasan statistik padat (format teks baris ringkas, bukan JSON bersarang penuh spasi).
3. **Zero-LLM Bypass:** Sapaan ringan (*"halo"*, *"terima kasih"*) serta pertanyaan di luar cakupan data SIPADI (`out_of_scope`) langsung ditangani secara lokal di Python (**0 token Gemini terpakai**).
4. **Glosarium Statis Cepat:** Jika pengguna hanya bertanya arti dasar istilah standar (*"Apa itu ku/ha?"*) tanpa konteks angka wilayah, dapat dijawab langsung dari `chatbot_faq.json` atau memakai prompt sangat kecil.

### 4.2 Penghematan Token Output (~70–150 Token per Jawaban)
Menggunakan field terverifikasi dari SDK **`google-genai`** (`types.GenerateContentConfig` dan `types.ThinkingConfig`):

1. **Single-Field Schema (`ChatReplySchema`):**
   Gemini **hanya** menghasilkan satu field teks jawaban `reply`, sementara `citations` (badge sumber data) dan `suggestedFollowups` (maks 2 pertanyaan lanjutan) dibentuk **100% deterministik di backend Python** dari baris database yang memang baru di-query! Hasilnya: **hemat ~100–180 token output** per tanya dan **0 risiko halusinasi pada label sitasi**.
   ```python
   class ChatReplySchema(BaseModel):
       reply: str = Field(
           ...,
           description="Penjelasan Bahasa Indonesia yang sangat mudah dimengerti (maksimal 90 kata), langsung menjawab inti kebingungan, tanpa garis pemisah dashed."
       )
   ```
2. **Pembatasan Ketat Konfigurasi SDK:**
   ```python
   config = types.GenerateContentConfig(
       system_instruction=COMPACT_SYSTEM_INSTRUCTION,
       temperature=0.2,
       max_output_tokens=280,
       thinking_config=types.ThinkingConfig(thinking_level="MINIMAL"),
       response_mime_type="application/json",
       response_schema=ChatReplySchema,
   )
   ```
   - `max_output_tokens=280` mencegah jawaban panjang bertele-tele dan menjaga biaya/kuota token.
   - `thinking_config=types.ThinkingConfig(thinking_level="MINIMAL")` menekan pemakaian *thinking token* tersembunyi pada pertanyaan klarifikasi sederhana (disertai fallback otomatis memanggil ulang tanpa `thinking_config` bila varian endpoint tertentu menolaknya).
   - Instruksi ketat di `COMPACT_SYSTEM_INSTRUCTION`: *"Jawab maksimal 3–4 kalimat pendek atau 3 poin singkat. Dilarang memakai garis pemisah dashed (`---` / `--`), dilarang mengarang angka, dan dilarang memakai kata terlarang."*

### 4.3 Mode Fallback Deterministik
Jika `GEMINI_API_KEY` belum diisi, limit tercapai, atau terjadi timeout, `backend/chat_rag.py` otomatis menyusun penjelasan sederhana berbasis angka nyata dari SQL/metadata + sitasi sumber dengan menandai `aiMeta: { model: "deterministic-fallback", fallback: true }`.

---

## 5. Kontrak REST API Tanpa Session (`backend/main.py`)

Penambahan 2 endpoint pada [`backend/main.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/main.py) (tanpa menyentuh `ml_engine.py`, `model_config.py`, `validator.py`, maupun skema DB):

### 5.1 `POST /api/chat/ask`
- **Request Body:**
  ```json
  {
    "message": "Kenapa bulan Agustus produktivitasnya lebih rendah?",
    "run_id": "run_xxx_baseline",
    "region": "klungkung",
    "year": 2024,
    "active_tab": "trends"
  }
  ```
  *(Perhatikan: tidak ada `session_id` dan tidak ada `history`.)*
- **Response (`200 OK`):**
  ```json
  {
    "reply": "Pada Agustus 2024 di Klungkung, produktivitas tercatat 5.80 ton/ha (58.0 ku/ha), lebih rendah dibanding puncak Juli sebesar 6.65 ton/ha. Hal ini sejalan dengan curah hujan bulanan yang lebih kering pada bulan tersebut sebesar 88 mm. Artinya, pasokan air alami berkurang sehingga pengairan saluran perlu dijaga lebih rutin.",
    "citations": [
      {
        "type": "dataset",
        "label": "Data Bulanan Klungkung 2024",
        "detail": "Agustus: 5.80 ton/ha • Curah hujan 88 mm"
      }
    ],
    "suggestedFollowups": [
      "Saran pengairan saat hujan rendah",
      "Bandingkan dengan daerah lain di Bali"
    ],
    "resolvedContext": {
      "runId": "run_xxx_baseline",
      "modelName": "XGBoost Baseline - Model B",
      "regionId": "klungkung",
      "regionName": "Klungkung",
      "year": 2024,
      "intent": "monthly_anomaly"
    },
    "outOfScope": false,
    "aiMeta": {
      "model": "gemini-3.5-flash-lite",
      "fallback": false,
      "latencyMs": 520,
      "outputTokenCap": 280
    }
  }
  ```

### 5.2 `GET /api/chat/suggestions?run_id=...&region=...&year=...&active_tab=...`
Mengembalikan **3–4 pertanyaan klarifikasi siap klik** yang langsung relevan dengan tab dan filter yang sedang dibuka pengguna (misalnya ketika berada di tab `xai`, pertanyaan yang muncul tentang arti SHAP & ALE; ketika di `overview`, pertanyaan tentang arti status kategori & perbandingan Bali).

### 5.3 Validasi & Keamanan
- Panjang `message` dibatasi `1–400` karakter agar fokus pada pertanyaan klarifikasi ringkas.
- Sanitasi teks respons di backend memastikan tidak ada pola garis `--` / `---` pada isi `reply`.
- Rate limiting ringan *in-memory* per IP (mis. 15 permintaan/menit).

---

## 6. Rancangan UI Widget Penjelas (Tanpa Dashed & Ramah Orang Tua)

Chatbot dipasang sebagai komponen pendamping ringan di sudut kanan bawah pada [`DashboardLayout.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/components/layout/DashboardLayout.tsx), sehingga selalu bisa diakses saat pengguna merasa bingung di halaman mana pun tanpa memenuhi layar.

### 6.1 Daftar File Frontend
1. **[`src/types/index.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/types/index.ts)**: tipe `ChatCitation`, `ChatClarificationItem`, `ChatAskRequest`, `ChatAskResponse`, dan `ChatSuggestionResponse`.
2. **[`src/services/apiService.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/services/apiService.ts)**: method `askChatbot(payload)` dan `getChatSuggestions(region, year, runId, activeTab)`.
3. **`src/hooks/useSipadiChat.ts`** *(baru)*: state sementara di memori komponen saja (reset otomatis saat tutup sesi browser atau klik tombol **Bersihkan**; tanpa `sessionStorage` dan tanpa ID sesi). Otomatis mengambil filter aktif dari [`FilterContext.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/context/FilterContext.tsx) dan [`ModelRunContext.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/context/ModelRunContext.tsx).
4. **`src/components/chat/ChatMessageBubble.tsx`** *(baru)*: merender pertanyaan dan jawaban penjelas dengan format yang tenang dan mudah dibaca.
5. **`src/components/chat/SipadiChatWidget.tsx`** *(baru)*: tombol pemicu mengambang (*"Masih Bingung? Tanya Data"*) dan panel Q&A ringkas.
6. **[`src/components/layout/DashboardLayout.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/components/layout/DashboardLayout.tsx)**: memasang `<SipadiChatWidget />`.

### 6.2 Aturan Visual Wajib pada Pesan & Widget
- **Zero `dashed` di Seluruh Komponen Pesan & Panel:**
  - Bubble pesan asisten, bubble pesan pengguna, pill sitasi sumber, pembatas header/footer, dan tombol pertanyaan cepat semuanya memakai **`border` solid** (`border-solid border-[#D5DED3]`). **Dilarang keras** menggunakan kelas `border-dashed`, `outline-dashed`, atau garis teks `--` / `---` di dalam isi message.
- **Palet Botani Tenang SIPADI:**
  - Header & bubble pengguna: `#164A32` dengan teks putih bersih.
  - Latar panel & kartu pesan asisten: `#FAF8F2` dan `#ECF3EC` dengan teks gelap `#1E2E23` yang kontras tinggi dan nyaman untuk mata orang tua (`14px–15px`, `leading-relaxed`).
  - Pill sitasi & saran cepat: `#E1EFE2` / `#F5EBD6` dengan sudut membulat lembut (`rounded-xl`).
- **Tanpa Ikon Panah pada Tombol:** Gunakan label teks jelas seperti **Tanya Asisten**, **Kirim**, dan **Tanya Ulang**.

---

## 7. Roadmap Implementasi (2 Fase Ringkas)

Karena tidak membutuhkan session maupun migrasi database, implementasi cukup dibagi menjadi **2 fase cepat**:

1. **Fase 1 — Backend Stateless RAG & Optimasi Token Gemini 3.5 Flash-Lite**
   - Membuat `backend/knowledge/chatbot_faq.json` (glosarium istilah awam & catatan 17 baris `NULL`).
   - Membuat `backend/chat_rag.py` (intent/entity router stateless, targeted SQL & XAI retriever ringkas, zero-LLM bypass untuk OOS/sapaan, prompt ramah awam, konfigurasi `max_output_tokens=280` & `thinking_level="MINIMAL"`, pembersih teks tanpa dashed, serta deterministic citations & fallback).
   - Menambahkan `POST /api/chat/ask` dan `GET /api/chat/suggestions` di [`backend/main.py`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/backend/main.py).
   - Verifikasi endpoint & panjang token via `FastAPI TestClient`.

2. **Fase 2 — Frontend Widget Penjelas (Tanpa Dashed & Kontekstual)**
   - Menambahkan tipe di [`src/types/index.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/types/index.ts) dan fungsi request di [`src/services/apiService.ts`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/services/apiService.ts).
   - Membuat `useSipadiChat.ts`, `ChatMessageBubble.tsx`, dan `SipadiChatWidget.tsx`, lalu memasangnya pada [`DashboardLayout.tsx`](file:///c:/Users/iputu/Documents/Kuliah/Semester%205/Sistem%20Cerdas%20(B)/web%20project/src/components/layout/DashboardLayout.tsx).
   - Audit visual UI (memastikan zero `border-dashed`, teks terbaca jelas, dan respons tidak meluap) serta verifikasi `npm run build`.

---

## 8. Skenario Pengujian & Kriteria Lulus

| No | Skenario Uji | Kriteria Lulus |
|---|---|---|
| 1 | Tanya dengan konteks layar aktif (*"Maksud status Tinggi di sini apa?"*) | Otomatis membaca `region`, `year`, dan `run_id` aktif tanpa butuh session/riwayat chat; bahasa penjelasan awam & menyertakan `ton/ha` serta `ku/ha`. |
| 2 | Kebingungan grafik XAI (*"Maksud Hasil Panen Bulan Lalu di grafik itu apa?"*) | Menjelaskan arti fitur lag-1 dan bobot SHAP-nya secara sederhana tanpa jargon teknis yang membingungkan. |
| 3 | Pertanyaan di luar domain (*"Harga beras hari ini berapa?"*) | Dijawab lokal (`0` token Gemini) dengan penolakan sopan (`outOfScope = true`) tanpa halusinasi. |
| 4 | Kepatuhan bebas `dashed` & hemat token | Respons `reply` bebas garis `--`/`---`, panjang ringkas sesuai `max_output_tokens = 280` & `thinking_level = "MINIMAL"`, dan komponen UI memakai 100% border solid. |
| 5 | Mode Offline / Tanpa API Key | `POST /api/chat/ask` tetap mengembalikan jawaban deterministik berbasis data nyata (`fallback = true`) beserta sitasi. |
| 6 | Integritas Sistem & Build | Startup server SQLite/Alembic tetap bersih tanpa perubahan skema, `TestClient` lulus, dan `npm run build` selesai dengan exit code `0`. |
