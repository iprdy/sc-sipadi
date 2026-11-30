export interface HumanFeatureInfo {
  label: string;
  technical: string;
  description: string;
}

const FEATURE_DICTIONARY: Record<string, Omit<HumanFeatureInfo, 'technical'>> = {
  produktivitas_lag1: {
    label: 'Hasil Panen Bulan Lalu',
    description: 'Produktivitas padi pada 1 bulan sebelumnya di wilayah yang sama.',
  },
  'produktivitas lag-1': {
    label: 'Hasil Panen Bulan Lalu',
    description: 'Produktivitas padi pada 1 bulan sebelumnya di wilayah yang sama.',
  },
  produktivitas_roll3_lag1: {
    label: 'Rata-rata Panen 3 Bulan Terakhir',
    description: 'Tren kestabilan hasil panen selama 3 bulan sebelumnya.',
  },
  'produktivitas rolling-3': {
    label: 'Rata-rata Panen 3 Bulan Terakhir',
    description: 'Tren kestabilan hasil panen selama 3 bulan sebelumnya.',
  },
  ndvi: {
    label: 'Kehijauan Kanopi (NDVI)',
    description: 'Indeks kerapatan & kesehatan daun padi dari citra satelit (skala 0–1).',
  },
  lst: {
    label: 'Suhu Permukaan Tanah (LST)',
    description: 'Suhu permukaan lahan sawah (°C); di atas 32°C berpotensi memicu stres panas.',
  },
  rainfall: {
    label: 'Curah Hujan Bulanan',
    description: 'Rata-rata presipitasi bulanan (mm/bulan) sebagai penyangga pasokan air.',
  },
  bulan: {
    label: 'Bulan Kalender',
    description: 'Posisi bulan tanam/panen dalam siklus tahunan.',
  },
  sin_month: {
    label: 'Pola Musim Tanam (Siklus Awal)',
    description: 'Representasi siklus musiman kalender untuk menangkap fase tanam/panen.',
  },
  'sinus bulan': {
    label: 'Pola Musim Tanam (Siklus Awal)',
    description: 'Representasi siklus musiman kalender untuk menangkap fase tanam/panen.',
  },
  cos_month: {
    label: 'Pola Musim Tanam (Siklus Tengah)',
    description: 'Pasangan siklus musiman kalender untuk membedakan puncak musim hujan & kemarau.',
  },
  'kosinus bulan': {
    label: 'Pola Musim Tanam (Siklus Tengah)',
    description: 'Pasangan siklus musiman kalender untuk membedakan puncak musim hujan & kemarau.',
  },
  tahun: {
    label: 'Tren Antar-Tahun',
    description: 'Perubahan pola produktivitas dari tahun ke tahun.',
  },
  kabupaten: {
    label: 'Karakteristik Wilayah',
    description: 'Perbedaan karakter topografi, irigasi, dan iklim antar kabupaten/kota di Bali.',
  },
  'kabupaten/kota': {
    label: 'Karakteristik Wilayah',
    description: 'Perbedaan karakter topografi, irigasi, dan iklim antar kabupaten/kota di Bali.',
  },
};

export function getHumanFeatureInfo(rawName: string): HumanFeatureInfo {
  const normalized = rawName.trim().toLowerCase();
  const matched = FEATURE_DICTIONARY[normalized];
  if (matched) {
    return {
      ...matched,
      technical: rawName,
    };
  }
  return {
    label: rawName,
    technical: rawName,
    description: 'Variabel fitur yang diproses model dalam estimasi produktivitas padi.',
  };
}
