import type { Connection, RowDataPacket } from 'mysql2/promise';
import {
  TOP_DISEASE_RANAP_ROOMS,
  resolveReportingWardId,
  type KlpcmServiceType,
  type RmeAuditRecapPayload,
  type RmeDateBasis,
  type RmeDocumentPreviewPayload,
  type RmeMonthlyTrendPoint,
  type RmePatientAuditRow,
  type RmePatientDetailItem,
  type RmePatientDetailPayload,
  type RmePreviewSection,
  type RmeRecapDoctorRow,
  type RmeRecapDocumentRow,
  type RmeRecapPenjaminRow,
  type RmeRecapUnitRow,
  type RmeServiceSummary,
  type RmeVisitCategory,
} from './rm-types';
import {
  calculateReturnDays,
  isReturnOnTime,
  summarizeRmeServiceOption1,
} from './rm-calculations';
import {
  computePatientAgeYears,
  isValidSqlDate,
  mapSimrsBangsalToSheetId,
  mapSimrsPoliToExpeditionPoli,
} from './simrs-mapping';

const SAFE_TABLE_RE = /^[a-z0-9_]+$/;

const CONSOLIDATED_ROOM_NAME_BY_ID = new Map<string, string>(
  TOP_DISEASE_RANAP_ROOMS.map((r) => [r.id, r.nama])
);

interface RmeSettingRow extends RowDataPacket {
  id: number;
  jenis_rawat: 'Ranap' | 'Ralan';
  kd_unit: string;
  kd_pj: string;
  kategori: RmeVisitCategory;
  nm_dokumen: string;
  nm_tabel: string;
  urutan: number;
}

interface ParsedRmeSetting {
  id: number;
  jenisRawat: 'Ranap' | 'Ralan';
  kdUnit: string;
  kdPj: string;
  kategori: RmeVisitCategory;
  nmDokumen: string;
  tables: string[];
  urutan: number;
}

interface SupportingDocSpec {
  key: string;
  label: string;
  unitLabel: string;
  tables: string[];
  ranapStatusOnly?: boolean;
}

const RANAP_SUPPORTING_CATALOG: SupportingDocSpec[] = [
  { key: 'surat_persetujuan_umum', label: 'Surat Persetujuan Umum (General Consent)', unitLabel: 'Terisi', tables: ['surat_persetujuan_umum'] },
  { key: 'permintaan_ranap', label: 'Surat Permintaan Rawat Inap', unitLabel: 'Terisi', tables: ['permintaan_ranap'] },
  { key: 'bridging_surat_pri_bpjs', label: 'Surat Perintah Rawat Inap (SPRI BPJS)', unitLabel: 'Terisi', tables: ['bridging_surat_pri_bpjs'] },
  { key: 'surat_persetujuan_rawat_inap', label: 'Surat Persetujuan Rawat Inap', unitLabel: 'Terisi', tables: ['surat_persetujuan_rawat_inap'] },
  { key: 'persetujuan_penolakan_tindakan', label: 'Persetujuan / Penolakan Tindakan (Informed Consent)', unitLabel: 'Dokumen', tables: ['persetujuan_penolakan_tindakan'] },
  { key: 'surat_penolakan_anjuran_medis', label: 'Penolakan Anjuran Medis', unitLabel: 'Dokumen', tables: ['surat_penolakan_anjuran_medis'] },
  { key: 'surat_pulang_atas_permintaan_sendiri', label: 'Pulang Atas Permintaan Sendiri (APS)', unitLabel: 'Dokumen', tables: ['surat_pulang_atas_permintaan_sendiri'] },
  { key: 'persetujuan_penundaan_pelayanan', label: 'Persetujuan Penundaan Pelayanan', unitLabel: 'Dokumen', tables: ['persetujuan_penundaan_pelayanan'] },
  { key: 'bridging_sep', label: 'Bridging SEP BPJS (Rawat Inap)', unitLabel: 'Terisi', tables: ['bridging_sep'] },
  { key: 'transfer_pasien_antar_ruang', label: 'Transfer Pasien Antar Ruang', unitLabel: 'Record', tables: ['transfer_pasien_antar_ruang'] },
  { key: 'penilaian_medis_ranap', label: 'Penilaian Awal Medis Rawat Inap (Umum / DPJP)', unitLabel: 'Terisi', tables: ['penilaian_medis_ranap'] },
  { key: 'penilaian_medis_ranap_kandungan', label: 'Penilaian Awal Medis Rawat Inap Kebidanan & Kandungan', unitLabel: 'Terisi', tables: ['penilaian_medis_ranap_kandungan'] },
  { key: 'penilaian_medis_ranap_neonatus', label: 'Pengkajian Awal Medis Rawat Inap Neonatus', unitLabel: 'Terisi', tables: ['penilaian_medis_ranap_neonatus'] },
  { key: 'penilaian_medis_ranap_jantung', label: 'Penilaian Awal Medis Rawat Inap Jantung', unitLabel: 'Terisi', tables: ['penilaian_medis_ranap_jantung'] },
  { key: 'penilaian_medis_ranap_psikiatrik', label: 'Penilaian Awal Medis Rawat Inap Psikiatrik', unitLabel: 'Terisi', tables: ['penilaian_medis_ranap_psikiatrik'] },
  { key: 'penilaian_awal_keperawatan_ranap', label: 'Penilaian Awal Keperawatan Rawat Inap (Umum / Dewasa)', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_ranap'] },
  { key: 'penilaian_awal_keperawatan_kebidanan_ranap', label: 'Penilaian Awal Keperawatan Kebidanan Rawat Inap', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_kebidanan_ranap'] },
  { key: 'penilaian_awal_keperawatan_ranap_bayi', label: 'Penilaian Awal Keperawatan Rawat Inap Bayi / Anak', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_ranap_bayi'] },
  { key: 'penilaian_awal_keperawatan_ranap_neonatus', label: 'Pengkajian Awal Keperawatan Rawat Inap Neonatus', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_ranap_neonatus'] },
  { key: 'pemeriksaan_ranap', label: 'CPPT / SOAPIE Rawat Inap (Catatan Terintegrasi)', unitLabel: 'Catatan', tables: ['pemeriksaan_ranap'] },
  { key: 'catatan_keperawatan_ranap', label: 'Catatan Perkembangan Keperawatan Ranap', unitLabel: 'Catatan', tables: ['catatan_keperawatan_ranap'] },
  { key: 'tindakan_ranap', label: 'Tindakan & Visite Rawat Inap', unitLabel: 'Tindakan', tables: ['rawat_inap_dr', 'rawat_inap_pr', 'rawat_inap_drpr'] },
  { key: 'periksa_lab', label: 'Pemeriksaan Laboratorium & Hasil', unitLabel: 'Order/Hasil', tables: ['periksa_lab', 'permintaan_lab'] },
  { key: 'periksa_radiologi', label: 'Pemeriksaan Radiologi & Foto Rontgen', unitLabel: 'Pemeriksaan', tables: ['periksa_radiologi'] },
  { key: 'hasil_pemeriksaan_usg', label: 'Hasil Pemeriksaan USG & Gambar', unitLabel: 'Pemeriksaan', tables: ['hasil_pemeriksaan_usg', 'hasil_pemeriksaan_usg_gynecologi'] },
  { key: 'hasil_pemeriksaan_ekg', label: 'Pemeriksaan EKG & Gambar', unitLabel: 'Terisi', tables: ['hasil_pemeriksaan_ekg'] },
  { key: 'resep_obat', label: 'Resep & Terapi Obat Ranap', unitLabel: 'Resep', tables: ['resep_obat'] },
  { key: 'berkas_digital_perawatan', label: 'Berkas Digital Perawatan (PDF / Scan)', unitLabel: 'File', tables: ['berkas_digital_perawatan'] },
  { key: 'asuhan_gizi', label: 'Asuhan Gizi Ranap', unitLabel: 'Terisi', tables: ['asuhan_gizi'] },
  { key: 'monitoring_asuhan_gizi', label: 'Monitoring & Evaluasi Asuhan Gizi', unitLabel: 'Terisi', tables: ['monitoring_asuhan_gizi'] },
  { key: 'catatan_adime_gizi', label: 'Catatan ADIME Gizi', unitLabel: 'Terisi', tables: ['catatan_adime_gizi'] },
  { key: 'pemeriksaan_ranap_sbar', label: 'Komunikasi Efektif SBAR Ranap', unitLabel: 'Catatan', tables: ['pemeriksaan_ranap_sbar'] },
  { key: 'catatan_observasi_ranap', label: 'Catatan Observasi Pasien Ranap', unitLabel: 'Observasi', tables: ['catatan_observasi_ranap'] },
  { key: 'catatan_observasi_ranap_kebidanan', label: 'Catatan Observasi Kebidanan Ranap', unitLabel: 'Observasi', tables: ['catatan_observasi_ranap_kebidanan'] },
  { key: 'catatan_observasi_ranap_postpartum', label: 'Catatan Observasi Post Partum', unitLabel: 'Observasi', tables: ['catatan_observasi_ranap_postpartum'] },
  { key: 'catatan_observasi_perina', label: 'Catatan Observasi Perinatologi', unitLabel: 'Observasi', tables: ['catatan_observasi_perina'] },
  { key: 'catatan_observasi_bayi', label: 'Catatan Observasi Bayi', unitLabel: 'Observasi', tables: ['catatan_observasi_bayi'] },
  { key: 'perencanaan_pemulangan', label: 'Perencanaan Pemulangan Pasien (Discharge Planning)', unitLabel: 'Terisi', tables: ['perencanaan_pemulangan'] },
  { key: 'pelaksanaan_informasi_edukasi', label: 'Pelaksanaan Informasi & Edukasi Terintegrasi', unitLabel: 'Terisi', tables: ['pelaksanaan_informasi_edukasi'] },
  { key: 'rekonsiliasi_obat', label: 'Rekonsiliasi Obat Ranap', unitLabel: 'Terisi', tables: ['rekonsiliasi_obat'] },
  { key: 'konseling_farmasi', label: 'Konseling Farmasi', unitLabel: 'Terisi', tables: ['konseling_farmasi'] },
  { key: 'laporan_operasi', label: 'Laporan Operasi / Kebidanan', unitLabel: 'Dokumen', tables: ['laporan_operasi'] },
  { key: 'laporan_tindakan', label: 'Laporan Tindakan Medis', unitLabel: 'Dokumen', tables: ['laporan_tindakan'] },
  { key: 'catatan_persalinan', label: 'Catatan Persalinan / Partogram', unitLabel: 'Dokumen', tables: ['catatan_persalinan'] },
  { key: 'penilaian_pre_induksi', label: 'Asuhan Pre-Induksi Anestesi', unitLabel: 'Dokumen', tables: ['penilaian_pre_induksi'] },
  { key: 'checklist_pre_operasi', label: 'Checklist Keselamatan Pasien Pre Operasi', unitLabel: 'Dokumen', tables: ['checklist_pre_operasi'] },
  { key: 'signin_sebelum_anestesi', label: 'Sign In Sebelum Anestesi (Surgical Safety)', unitLabel: 'Dokumen', tables: ['signin_sebelum_anestesi'] },
  { key: 'timeout_sebelum_insisi', label: 'Time Out Sebelum Insisi (Surgical Safety)', unitLabel: 'Dokumen', tables: ['timeout_sebelum_insisi'] },
  { key: 'signout_sebelum_menutup_luka', label: 'Sign Out Sebelum Menutup Luka (Surgical Safety)', unitLabel: 'Dokumen', tables: ['signout_sebelum_menutup_luka'] },
  { key: 'checklist_post_operasi', label: 'Checklist Post Operasi', unitLabel: 'Dokumen', tables: ['checklist_post_operasi'] },
  { key: 'penilaian_pre_operasi', label: 'Pengkajian Pre Operasi', unitLabel: 'Dokumen', tables: ['penilaian_pre_operasi'] },
  { key: 'catatan_anestesi_sedasi', label: 'Catatan Anestesi & Sedasi', unitLabel: 'Dokumen', tables: ['catatan_anestesi_sedasi'] },
  { key: 'penilaian_pre_anestesi', label: 'Asuhan Pre Anestesi', unitLabel: 'Dokumen', tables: ['penilaian_pre_anestesi'] },
  { key: 'checklist_kesiapan_anestesi', label: 'Checklist Kesiapan Anestesi', unitLabel: 'Dokumen', tables: ['checklist_kesiapan_anestesi'] },
  { key: 'skor_aldrette_pasca_anestesi', label: 'Skor Aldrette Pasca Anestesi', unitLabel: 'Dokumen', tables: ['skor_aldrette_pasca_anestesi'] },
  { key: 'skor_steward_pasca_anestesi', label: 'Skor Steward Pasca Anestesi', unitLabel: 'Dokumen', tables: ['skor_steward_pasca_anestesi'] },
  { key: 'skor_bromage_pasca_anestesi', label: 'Skor Bromage Pasca Anestesi', unitLabel: 'Dokumen', tables: ['skor_bromage_pasca_anestesi'] },
  { key: 'checklist_kriteria_masuk_hcu', label: 'Checklist Kriteria Masuk HCU', unitLabel: 'Dokumen', tables: ['checklist_kriteria_masuk_hcu'] },
  { key: 'checklist_kriteria_keluar_hcu', label: 'Checklist Kriteria Keluar HCU', unitLabel: 'Dokumen', tables: ['checklist_kriteria_keluar_hcu'] },
  { key: 'checklist_kriteria_masuk_icu', label: 'Checklist Kriteria Masuk ICU', unitLabel: 'Dokumen', tables: ['checklist_kriteria_masuk_icu'] },
  { key: 'checklist_kriteria_keluar_icu', label: 'Checklist Kriteria Keluar ICU', unitLabel: 'Dokumen', tables: ['checklist_kriteria_keluar_icu'] },
  { key: 'checklist_kriteria_masuk_isolasi', label: 'Checklist Kriteria Masuk Ruang Isolasi', unitLabel: 'Dokumen', tables: ['checklist_kriteria_masuk_isolasi'] },
  { key: 'checklist_kriteria_keluar_isolasi', label: 'Checklist Kriteria Keluar Ruang Isolasi', unitLabel: 'Dokumen', tables: ['checklist_kriteria_keluar_isolasi'] },
  { key: 'penilaian_lanjutan_resiko_jatuh_dewasa', label: 'Asuhan Lanjutan Risiko Jatuh Dewasa', unitLabel: 'Dokumen', tables: ['penilaian_lanjutan_resiko_jatuh_dewasa'] },
  { key: 'penilaian_lanjutan_resiko_jatuh_anak', label: 'Asuhan Lanjutan Risiko Jatuh Anak', unitLabel: 'Dokumen', tables: ['penilaian_lanjutan_resiko_jatuh_anak'] },
  { key: 'penilaian_lanjutan_resiko_jatuh_lansia', label: 'Asuhan Lanjutan Risiko Jatuh Lansia', unitLabel: 'Dokumen', tables: ['penilaian_lanjutan_resiko_jatuh_lansia'] },
  { key: 'penilaian_lanjutan_resiko_jatuh_geriatri', label: 'Asuhan Lanjutan Risiko Jatuh Geriatri', unitLabel: 'Dokumen', tables: ['penilaian_lanjutan_resiko_jatuh_geriatri'] },
  { key: 'pemantauan_pews_dewasa', label: 'Pemantauan PEWS / EWS Dewasa', unitLabel: 'Observasi', tables: ['pemantauan_pews_dewasa'] },
  { key: 'pemantauan_pews_anak', label: 'Pemantauan PEWS Anak', unitLabel: 'Observasi', tables: ['pemantauan_pews_anak'] },
  { key: 'icu_daily_checklist', label: 'ICU Daily Checklist', unitLabel: 'Dokumen', tables: ['icu_daily_checklist'] },
  { key: 'icu_handover_sbar', label: 'ICU Handover SBAR', unitLabel: 'Catatan', tables: ['icu_handover_sbar'] },
  { key: 'penilaian_risiko_dekubitus', label: 'Asuhan Risiko Dekubitus', unitLabel: 'Dokumen', tables: ['penilaian_risiko_dekubitus'] },
  { key: 'monitoring_reaksi_tranfusi', label: 'Monitoring Reaksi Transfusi Darah', unitLabel: 'Dokumen', tables: ['monitoring_reaksi_tranfusi'] },
  { key: 'penilaian_bayi_baru_lahir', label: 'Penilaian Bayi Baru Lahir', unitLabel: 'Dokumen', tables: ['penilaian_bayi_baru_lahir'] },
  { key: 'konsultasi_medik', label: 'Konsultasi Medik', unitLabel: 'Dokumen', tables: ['konsultasi_medik'] },
  { key: 'pelayanan_informasi_obat', label: 'Pelayanan Informasi Obat (PIO)', unitLabel: 'Dokumen', tables: ['pelayanan_informasi_obat'] },
  { key: 'diagnosa_pasien', label: 'Diagnosa ICD-10 (Ranap)', unitLabel: 'Diagnosa', tables: ['diagnosa_pasien'], ranapStatusOnly: true },
  { key: 'prosedur_pasien', label: 'Prosedur ICD-9 CM (Ranap)', unitLabel: 'Prosedur', tables: ['prosedur_pasien'], ranapStatusOnly: true },
  { key: 'resume_pasien_ranap', label: 'Resume Medis Pasien Pulang (Ringkasan Pulang Ranap)', unitLabel: 'Terisi', tables: ['resume_pasien_ranap'] },
  { key: 'billing', label: 'Billing & Rincian Tagihan Ranap', unitLabel: 'Terisi', tables: ['billing'], ranapStatusOnly: true },
];

const RALAN_SUPPORTING_CATALOG: SupportingDocSpec[] = [
  { key: 'surat_persetujuan_umum', label: 'General Consent (Persetujuan Umum)', unitLabel: 'Terisi', tables: ['surat_persetujuan_umum'] },
  { key: 'bridging_sep', label: 'Data SEP BPJS', unitLabel: 'Terisi', tables: ['bridging_sep'] },
  { key: 'data_triase_igd', label: 'Triase Gawat Darurat', unitLabel: 'Terisi', tables: ['data_triase_igd'] },
  { key: 'penilaian_awal_keperawatan_igd', label: 'Pengkajian Awal Keperawatan IGD', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_igd'] },
  { key: 'penilaian_medis_igd', label: 'Pengkajian Awal Medis IGD', unitLabel: 'Terisi', tables: ['penilaian_medis_igd'] },
  { key: 'penilaian_awal_keperawatan_ralan', label: 'Pengkajian Awal Keperawatan Rawat Jalan Umum', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_ralan'] },
  { key: 'penilaian_awal_keperawatan_kebidanan', label: 'Pengkajian Awal Keperawatan Kebidanan', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_kebidanan'] },
  { key: 'penilaian_awal_keperawatan_ralan_bayi', label: 'Pengkajian Awal Keperawatan Bayi/Anak', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_ralan_bayi'] },
  { key: 'penilaian_awal_keperawatan_gigi', label: 'Pengkajian Awal Keperawatan Gigi & Mulut', unitLabel: 'Terisi', tables: ['penilaian_awal_keperawatan_gigi'] },
  { key: 'penilaian_medis_ralan', label: 'Pengkajian Awal Medis Rawat Jalan Umum', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan'] },
  { key: 'penilaian_medis_ralan_penyakit_dalam', label: 'Pengkajian Awal Medis Ralan Penyakit Dalam', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan_penyakit_dalam'] },
  { key: 'penilaian_medis_ralan_kandungan', label: 'Pengkajian Awal Medis Kebidanan & Kandungan', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan_kandungan'] },
  { key: 'penilaian_medis_ralan_anak', label: 'Pengkajian Awal Medis Ralan Bayi/Anak', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan_anak'] },
  { key: 'penilaian_medis_ralan_bedah', label: 'Pengkajian Awal Medis Ralan Bedah', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan_bedah'] },
  { key: 'penilaian_medis_ralan_neurologi', label: 'Pengkajian Awal Medis Ralan Neurologi', unitLabel: 'Terisi', tables: ['penilaian_medis_ralan_neurologi'] },
  { key: 'penilaian_mcu', label: 'Pengkajian Awal Medis MCU', unitLabel: 'Terisi', tables: ['penilaian_mcu'] },
  { key: 'pemeriksaan_ralan', label: 'SOAP / CPPT Rawat Jalan', unitLabel: 'Catatan', tables: ['pemeriksaan_ralan'] },
  { key: 'tindakan_ralan', label: 'Tindakan Medis Rawat Jalan', unitLabel: 'Tindakan', tables: ['rawat_jl_dr', 'rawat_jl_pr', 'rawat_jl_drpr'] },
  { key: 'periksa_lab', label: 'Pemeriksaan Laboratorium & Hasil', unitLabel: 'Order/Hasil', tables: ['periksa_lab', 'permintaan_lab'] },
  { key: 'periksa_radiologi', label: 'Pemeriksaan Radiologi & Foto Rontgen', unitLabel: 'Pemeriksaan', tables: ['periksa_radiologi'] },
  { key: 'hasil_pemeriksaan_ekg', label: 'Hasil Pemeriksaan EKG', unitLabel: 'Terisi', tables: ['hasil_pemeriksaan_ekg'] },
  { key: 'hasil_pemeriksaan_usg', label: 'Hasil Pemeriksaan USG', unitLabel: 'Pemeriksaan', tables: ['hasil_pemeriksaan_usg', 'hasil_pemeriksaan_usg_gynecologi'] },
  { key: 'resep_obat', label: 'Resep Dokter & Penyerahan Obat', unitLabel: 'Resep', tables: ['resep_obat', 'detail_pemberian_obat'] },
  { key: 'edukasi_pasien_keluarga_rj', label: 'Edukasi Pasien & Keluarga Terintegrasi', unitLabel: 'Terisi', tables: ['edukasi_pasien_keluarga_rj', 'pelaksanaan_informasi_edukasi'] },
  { key: 'skrining_nutrisi_anak', label: 'Skrining Nutrisi Pasien Anak', unitLabel: 'Terisi', tables: ['skrining_nutrisi_anak'] },
  { key: 'berkas_digital_perawatan', label: 'Berkas Digital Perawatan (PDF / Scan)', unitLabel: 'File', tables: ['berkas_digital_perawatan'] },
  { key: 'diagnosa_pasien', label: 'Diagnosa ICD-10', unitLabel: 'Diagnosa', tables: ['diagnosa_pasien'] },
  { key: 'prosedur_pasien', label: 'Prosedur ICD-9 CM', unitLabel: 'Prosedur', tables: ['prosedur_pasien'] },
  { key: 'resume_pasien', label: 'Resume Pasien Rawat Jalan', unitLabel: 'Terisi', tables: ['resume_pasien'] },
  { key: 'billing', label: 'Biaya & Perawatan (Billing)', unitLabel: 'Terisi', tables: ['billing'] },
];

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function toTitleCaseIndonesian(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '-';
  const keepUpper = new Set(['IGD', 'UGD', 'ICU', 'HCU', 'NICU', 'PICU', 'MCU', 'OK', 'BPJS', 'SEP', 'SPRI', 'ICD', 'EKG', 'USG', 'KFR', 'THT', 'DOTS', 'MOW', 'MOP', 'TCM', 'THL', 'KK', 'KTP', 'RM', 'RME', 'CPPT', 'SOAP', 'SOAPIE', 'SBAR', 'ADIME', 'DPJP', 'PIO']);
  return cleaned
    .split(' ')
    .map((word) => {
      const upper = word.toUpperCase();
      if (keepUpper.has(upper)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function formatColumnLabel(col: string): string {
  return toTitleCaseIndonesian(col.replace(/_/g, ' '));
}

function formatRupiah(val: unknown): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? '-');
  return `Rp ${Math.round(num).toLocaleString('id-ID')}`;
}

function normalizeStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function classifyRalanService(kdPoli: string, nmPoli: string): 'igd' | 'rajal' {
  const kp = kdPoli.trim().toUpperCase();
  const np = nmPoli.trim().toUpperCase();
  if (kp === 'IGDK' || kp === 'IGD' || /\b(IGD|UGD)\b/.test(np)) {
    return 'igd';
  }
  return 'rajal';
}

function resolveRalanCategory(sttsDaftar: string, statusPoli: string): RmeVisitCategory {
  if (sttsDaftar.trim().toLowerCase() === 'baru') return 'Baru-Baru';
  if (statusPoli.trim().toLowerCase() === 'baru') return 'Lama-Baru';
  return 'Lama-Lama';
}

function labelRalanCategory(kat: RmeVisitCategory): string {
  if (kat === 'Baru-Baru') return 'Pasien Baru - Kunjungan Baru';
  if (kat === 'Lama-Baru') return 'Pasien Lama - Kunjungan Baru';
  if (kat === 'Lama-Lama') return 'Pasien Lama - Kunjungan Lama';
  return 'Rawat Inap';
}

function resolveRanapReportingRoom(
  kdBangsal: string,
  nmBangsal: string,
  ageYears: number | null
): { unitId: string; unitNama: string } {
  const sheetId = mapSimrsBangsalToSheetId(kdBangsal, nmBangsal, ageYears ?? 25);
  if (sheetId) {
    const reportingId = resolveReportingWardId(sheetId);
    const label = CONSOLIDATED_ROOM_NAME_BY_ID.get(reportingId);
    if (label) {
      return { unitId: reportingId, unitNama: label };
    }
  }
  const cleanName = toTitleCaseIndonesian(nmBangsal || kdBangsal || 'Ruang Lainnya');
  return {
    unitId: `simrs-bangsal-${(kdBangsal || cleanName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    unitNama: cleanName,
  };
}

function resolveRalanReportingUnit(
  kdPoli: string,
  nmPoli: string,
  layanan: 'igd' | 'rajal'
): { unitId: string; unitNama: string } {
  if (layanan === 'igd') {
    return { unitId: 'igd', unitNama: 'IGD' };
  }
  const mapped = mapSimrsPoliToExpeditionPoli(kdPoli, nmPoli);
  const label = mapped || toTitleCaseIndonesian(nmPoli || kdPoli || 'Poliklinik');
  return {
    unitId: `poli-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    unitNama: label,
  };
}

function mapStatusPulangBadge(
  layanan: KlpcmServiceType,
  rawStatus: string
): { label: string; tone: 'blue' | 'green' | 'orange' | 'red' | 'amber' | 'slate' } {
  const s = rawStatus.trim();
  const lower = s.toLowerCase();
  if (layanan === 'ranap') {
    if (!s || s === '-' || lower.includes('belum pulang')) {
      return { label: 'BELUM PULANG (DIRAWAT)', tone: 'blue' };
    }
    if (lower.includes('membaik') || lower.includes('sembuh')) {
      return { label: s.toUpperCase(), tone: 'green' };
    }
    if (lower.includes('rujuk')) {
      return { label: 'DIRUJUK', tone: 'orange' };
    }
    if (lower.includes('meninggal') || lower.includes('mati')) {
      return { label: 'MENINGGAL', tone: 'red' };
    }
    if (lower.includes('paksa') || lower.includes('aps')) {
      return { label: 'PULANG PAKSA / APS', tone: 'amber' };
    }
    return { label: s.toUpperCase(), tone: 'slate' };
  }
  if (lower === 'dirawat') return { label: 'DIRAWAT (RANAP)', tone: 'blue' };
  if (lower === 'sudah') return { label: 'SUDAH DIPERIKSA', tone: 'green' };
  if (lower === 'dirujuk') return { label: 'DIRUJUK', tone: 'orange' };
  if (lower === 'meninggal') return { label: 'MENINGGAL', tone: 'red' };
  if (lower === 'batal') return { label: 'BATAL', tone: 'slate' };
  return { label: (s || 'BELUM').toUpperCase(), tone: 'amber' };
}

async function getValidNoRawatTables(conn: Connection): Promise<Set<string>> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT LOWER(table_name) AS tbl
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND column_name = 'no_rawat'`
  );
  const set = new Set<string>();
  for (const r of rows) {
    const tbl = normalizeStr(r.tbl).toLowerCase();
    if (SAFE_TABLE_RE.test(tbl)) set.add(tbl);
  }
  return set;
}

async function fetchActiveRmeSettings(
  conn: Connection,
  validTables: Set<string>,
  jenisRawat?: 'Ranap' | 'Ralan'
): Promise<ParsedRmeSetting[]> {
  const sql = jenisRawat
    ? `SELECT id, jenis_rawat, kd_unit, kd_pj, kategori, nm_dokumen, nm_tabel, urutan
       FROM rme_setting_kelengkapan
       WHERE jenis_rawat = ? AND aktif = 'Ya'
       ORDER BY urutan ASC, id ASC`
    : `SELECT id, jenis_rawat, kd_unit, kd_pj, kategori, nm_dokumen, nm_tabel, urutan
       FROM rme_setting_kelengkapan
       WHERE aktif = 'Ya'
       ORDER BY jenis_rawat ASC, urutan ASC, id ASC`;

  const [rows] = await conn.query<RmeSettingRow[]>(
    sql,
    jenisRawat ? [jenisRawat] : []
  );

  return rows.map((r) => {
    const tables = normalizeStr(r.nm_tabel)
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => SAFE_TABLE_RE.test(t) && validTables.has(t));
    return {
      id: Number(r.id),
      jenisRawat: r.jenis_rawat === 'Ranap' ? 'Ranap' : 'Ralan',
      kdUnit: normalizeStr(r.kd_unit) || '-',
      kdPj: normalizeStr(r.kd_pj) || '-',
      kategori: (normalizeStr(r.kategori) as RmeVisitCategory) || 'Semua',
      nmDokumen: normalizeStr(r.nm_dokumen),
      tables,
      urutan: Number(r.urutan) || 0,
    };
  });
}

function getApplicableMandatorySettings(
  settings: ParsedRmeSetting[],
  jenisRawat: 'Ranap' | 'Ralan',
  kdUnit: string,
  kdPj: string,
  kategori: RmeVisitCategory
): ParsedRmeSetting[] {
  const seen = new Set<string>();
  const matched: ParsedRmeSetting[] = [];
  for (const st of settings) {
    if (st.jenisRawat !== jenisRawat) continue;
    if (st.kdUnit !== '-' && st.kdUnit !== kdUnit) continue;
    if (st.kdPj !== '-' && st.kdPj !== kdPj) continue;
    if (st.kategori !== 'Semua' && st.kategori !== kategori) continue;
    if (seen.has(st.nmDokumen)) continue;
    seen.add(st.nmDokumen);
    matched.push(st);
  }
  return matched;
}

async function batchQueryTablePresence(
  conn: Connection,
  tables: string[],
  noRawats: string[]
): Promise<Map<string, Set<string>>> {
  const presence = new Map<string, Set<string>>();
  if (noRawats.length === 0 || tables.length === 0) return presence;

  const chunks = chunkArray(noRawats, 400);

  await Promise.all(
    tables.map(async (tbl) => {
      if (!SAFE_TABLE_RE.test(tbl)) return;
      const found = new Set<string>();
      for (const chunk of chunks) {
        const ph = chunk.map(() => '?').join(',');
        try {
          const [rows] = await conn.query<RowDataPacket[]>(
            `SELECT DISTINCT no_rawat FROM \`${tbl}\` WHERE no_rawat IN (${ph})`,
            chunk
          );
          for (const row of rows) {
            const nr = normalizeStr(row.no_rawat);
            if (nr) found.add(nr);
          }
        } catch {
          // Gracefully ignore missing column/table edge cases
        }
      }
      presence.set(tbl, found);
    })
  );

  return presence;
}

function buildServiceSummary(rows: RmePatientAuditRow[]): RmeServiceSummary {
  return summarizeRmeServiceOption1(rows);
}

/**
 * Pulls automated RME KLPCM audit & full multi-dimension recap directly from SIMRS Khanza
 * using `rme_setting_kelengkapan` across ALL services (Rawat Inap, Rawat Jalan, IGD).
 */
export async function pullRmeAuditRecapFromSimrs(
  conn: Connection,
  startDate: string,
  endDate: string,
  dateBasis: RmeDateBasis = 'tgl_keluar'
): Promise<RmeAuditRecapPayload> {
  const validTables = await getValidNoRawatTables(conn);
  const allSettings = await fetchActiveRmeSettings(conn, validTables);

  // 1. Fetch Rawat Inap visits
  const ranapDateCol =
    dateBasis === 'tgl_masuk' ? 'ki.tgl_masuk' : 'ki.tgl_keluar';
  const ranapDateGuard =
    dateBasis === 'tgl_masuk'
      ? `${ranapDateCol} BETWEEN ? AND ?`
      : `${ranapDateCol} BETWEEN ? AND ? AND ki.tgl_keluar != '0000-00-00'`;

  const [ranapRowsRaw] = await conn.query<RowDataPacket[]>(
    `SELECT
       ki.no_rawat,
       ki.kd_kamar,
       ki.tgl_masuk,
       ki.jam_masuk,
       ki.tgl_keluar,
       ki.jam_keluar,
       ki.stts_pulang,
       ki.diagnosa_awal,
       ki.diagnosa_akhir,
       k.kelas,
       b.kd_bangsal,
       b.nm_bangsal,
       rp.no_rkm_medis,
       rp.umurdaftar,
       rp.sttsumur,
       rp.kd_pj,
       pj.png_jawab,
       d.nm_dokter AS dokter_reg,
       p.nm_pasien,
       p.jk,
       p.tgl_lahir,
       mb.kembali AS mutasi_kembali
     FROM kamar_inap ki
     INNER JOIN kamar k ON ki.kd_kamar = k.kd_kamar
     INNER JOIN bangsal b ON k.kd_bangsal = b.kd_bangsal
     INNER JOIN reg_periksa rp ON ki.no_rawat = rp.no_rawat
     INNER JOIN pasien p ON rp.no_rkm_medis = p.no_rkm_medis
     LEFT JOIN penjab pj ON rp.kd_pj = pj.kd_pj
     LEFT JOIN dokter d ON rp.kd_dokter = d.kd_dokter
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = ki.no_rawat
     WHERE ${ranapDateGuard}
       AND ki.stts_pulang != 'Pindah Kamar'
     ORDER BY ki.tgl_masuk DESC, ki.jam_masuk DESC`,
    [startDate, endDate]
  );

  // Deduplicate Ranap by no_rawat (keeping latest stay row)
  const ranapByNoRawat = new Map<string, RowDataPacket>();
  for (const r of ranapRowsRaw) {
    const nr = normalizeStr(r.no_rawat);
    if (nr && !ranapByNoRawat.has(nr)) {
      ranapByNoRawat.set(nr, r);
    }
  }

  // 2. Fetch Rawat Jalan + IGD visits
  const [ralanRowsRaw] = await conn.query<RowDataPacket[]>(
    `SELECT
       rp.no_rawat,
       rp.tgl_registrasi,
       rp.jam_reg,
       rp.no_rkm_medis,
       rp.umurdaftar,
       rp.sttsumur,
       rp.kd_poli,
       po.nm_poli,
       rp.kd_pj,
       pj.png_jawab,
       d.nm_dokter,
       rp.stts_daftar,
       rp.status_poli,
       rp.stts,
       p.nm_pasien,
       p.jk,
       p.tgl_lahir,
       mb.kembali AS mutasi_kembali
     FROM reg_periksa rp
     INNER JOIN pasien p ON rp.no_rkm_medis = p.no_rkm_medis
     INNER JOIN poliklinik po ON rp.kd_poli = po.kd_poli
     LEFT JOIN penjab pj ON rp.kd_pj = pj.kd_pj
     LEFT JOIN dokter d ON rp.kd_dokter = d.kd_dokter
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = rp.no_rawat
     WHERE rp.tgl_registrasi BETWEEN ? AND ?
       AND rp.status_lanjut = 'Ralan'
       AND rp.stts != 'Batal'
     ORDER BY rp.tgl_registrasi DESC, rp.jam_reg DESC`,
    [startDate, endDate]
  );

  const ralanByNoRawat = new Map<string, RowDataPacket>();
  for (const r of ralanRowsRaw) {
    const nr = normalizeStr(r.no_rawat);
    if (nr && !ranapByNoRawat.has(nr) && !ralanByNoRawat.has(nr)) {
      ralanByNoRawat.set(nr, r);
    }
  }

  const ranapNoRawats = Array.from(ranapByNoRawat.keys());
  const ralanNoRawats = Array.from(ralanByNoRawat.keys());
  const allNoRawats = [...ranapNoRawats, ...ralanNoRawats];

  // Collect tables referenced in rme_setting_kelengkapan
  const ranapTablesSet = new Set<string>();
  const ralanTablesSet = new Set<string>();
  for (const st of allSettings) {
    for (const t of st.tables) {
      if (st.jenisRawat === 'Ranap') ranapTablesSet.add(t);
      else ralanTablesSet.add(t);
    }
  }

  // Batch fetch DPJP Ranap + Primary Diagnosis + Table Presence in parallel!
  const dpjpRanapMap = new Map<string, string>();
  const diagnosaMap = new Map<string, { kode: string; nama: string }>();

  const [ranapPresence, ralanPresence] = await Promise.all([
    batchQueryTablePresence(conn, Array.from(ranapTablesSet), ranapNoRawats),
    batchQueryTablePresence(conn, Array.from(ralanTablesSet), ralanNoRawats),
    (async () => {
      for (const chunk of chunkArray(ranapNoRawats, 400)) {
        const ph = chunk.map(() => '?').join(',');
        try {
          const [dpjpRows] = await conn.query<RowDataPacket[]>(
            `SELECT dr.no_rawat, d.nm_dokter
             FROM dpjp_ranap dr
             INNER JOIN dokter d ON dr.kd_dokter = d.kd_dokter
             WHERE dr.no_rawat IN (${ph})`,
            chunk
          );
          for (const dr of dpjpRows) {
            const nr = normalizeStr(dr.no_rawat);
            const nm = normalizeStr(dr.nm_dokter);
            if (nr && nm && !dpjpRanapMap.has(nr)) dpjpRanapMap.set(nr, nm);
          }
        } catch {
          // Ignore if dpjp_ranap absent
        }
      }
    })(),
    (async () => {
      for (const chunk of chunkArray(allNoRawats, 400)) {
        const ph = chunk.map(() => '?').join(',');
        try {
          const [diagRows] = await conn.query<RowDataPacket[]>(
            `SELECT dp.no_rawat, dp.kd_penyakit, pen.nm_penyakit
             FROM diagnosa_pasien dp
             LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
             WHERE dp.no_rawat IN (${ph})
             ORDER BY dp.prioritas ASC`,
            chunk
          );
          for (const dg of diagRows) {
            const nr = normalizeStr(dg.no_rawat);
            if (nr && !diagnosaMap.has(nr)) {
              diagnosaMap.set(nr, {
                kode: normalizeStr(dg.kd_penyakit) || '-',
                nama: normalizeStr(dg.nm_penyakit) || '-',
              });
            }
          }
        } catch {
          // Ignore optional diagnosa lookup
        }
      }
    })(),
  ]);

  const patients: RmePatientAuditRow[] = [];
  const docCounterMap = new Map<
    string,
    {
      nmDokumen: string;
      jenisRawat: 'Ranap' | 'Ralan' | 'IGD';
      totalWajib: number;
      terisiCount: number;
    }
  >();

  // 3. Evaluate Ranap patients
  for (const r of ranapByNoRawat.values()) {
    const noRawat = normalizeStr(r.no_rawat);
    const kdBangsal = normalizeStr(r.kd_bangsal);
    const nmBangsal = normalizeStr(r.nm_bangsal);
    const kdPj = normalizeStr(r.kd_pj);
    const penjamin = normalizeStr(r.png_jawab) || kdPj || '-';
    const tglMasuk = isValidSqlDate(r.tgl_masuk)
      ? String(r.tgl_masuk).slice(0, 10)
      : startDate;
    const tglPulang = isValidSqlDate(r.tgl_keluar)
      ? String(r.tgl_keluar).slice(0, 10)
      : '';
    const refDate = tglPulang || tglMasuk;
    const ageYears = computePatientAgeYears(
      r.umurdaftar,
      r.sttsumur,
      r.tgl_lahir,
      refDate
    );
    const umurText =
      r.umurdaftar !== null && r.umurdaftar !== undefined && normalizeStr(r.sttsumur)
        ? `${r.umurdaftar} ${normalizeStr(r.sttsumur)}`
        : ageYears !== null
          ? `${ageYears} Th`
          : '-';

    const reportingRoom = resolveRanapReportingRoom(kdBangsal, nmBangsal, ageYears);
    const dpjp = dpjpRanapMap.get(noRawat) || normalizeStr(r.dokter_reg) || '-';
    const icd = diagnosaMap.get(noRawat);
    const diagnosaKode = icd?.kode || '-';
    const diagnosaNama =
      icd?.nama ||
      (normalizeStr(r.diagnosa_akhir) && normalizeStr(r.diagnosa_akhir) !== '-'
        ? normalizeStr(r.diagnosa_akhir)
        : normalizeStr(r.diagnosa_awal) || '-');

    const mandatoryDocs = getApplicableMandatorySettings(
      allSettings,
      'Ranap',
      kdBangsal,
      kdPj,
      'Semua'
    );

    const filledDocNames: string[] = [];
    const missingDocNames: string[] = [];

    for (const doc of mandatoryDocs) {
      const ok = doc.tables.some((t) => ranapPresence.get(t)?.has(noRawat));
      if (ok) filledDocNames.push(doc.nmDokumen);
      else missingDocNames.push(doc.nmDokumen);

      const docKey = `Ranap::${doc.nmDokumen}`;
      const prevDoc = docCounterMap.get(docKey) ?? {
        nmDokumen: doc.nmDokumen,
        jenisRawat: 'Ranap' as const,
        totalWajib: 0,
        terisiCount: 0,
      };
      prevDoc.totalWajib += 1;
      if (ok) prevDoc.terisiCount += 1;
      docCounterMap.set(docKey, prevDoc);
    }

    const totalMandatory = mandatoryDocs.length;
    const filledCount = filledDocNames.length;
    const missingCount = missingDocNames.length;
    const completenessPct =
      totalMandatory > 0 ? round1((filledCount / totalMandatory) * 100) : 100;
    const isComplete = totalMandatory > 0 && filledCount === totalMandatory;

    const tglKembaliRM = isValidSqlDate(r.mutasi_kembali)
      ? String(r.mutasi_kembali).slice(0, 10)
      : undefined;

    patients.push({
      noRawat,
      noRM: normalizeStr(r.no_rkm_medis),
      namaPasien: normalizeStr(r.nm_pasien),
      jenisKelamin: r.jk === 'P' ? 'P' : 'L',
      umurText,
      layanan: 'ranap',
      kdUnit: kdBangsal,
      nmUnitSimrs: nmBangsal,
      reportingUnitId: reportingRoom.unitId,
      reportingUnitNama: reportingRoom.unitNama,
      kdKamar: normalizeStr(r.kd_kamar),
      kelas: normalizeStr(r.kelas),
      tglMasuk,
      jamMasuk: normalizeStr(r.jam_masuk),
      tglPulang,
      tglKembaliRM,
      statusPulang:
        normalizeStr(r.stts_pulang) && normalizeStr(r.stts_pulang) !== '-'
          ? normalizeStr(r.stts_pulang)
          : 'Belum Pulang',
      kategori: 'Semua',
      kdPj,
      penjamin,
      dpjp,
      diagnosaKode,
      diagnosaNama,
      filledCount,
      totalMandatory,
      missingCount,
      completenessPct,
      isComplete,
      missingDocNames,
      filledDocNames,
    });
  }

  // 4. Evaluate Rawat Jalan + IGD patients
  for (const r of ralanByNoRawat.values()) {
    const noRawat = normalizeStr(r.no_rawat);
    const kdPoli = normalizeStr(r.kd_poli);
    const nmPoli = normalizeStr(r.nm_poli);
    const kdPj = normalizeStr(r.kd_pj);
    const penjamin = normalizeStr(r.png_jawab) || kdPj || '-';
    const layanan = classifyRalanService(kdPoli, nmPoli);
    const kategori = resolveRalanCategory(
      normalizeStr(r.stts_daftar),
      normalizeStr(r.status_poli)
    );
    const tglMasuk = isValidSqlDate(r.tgl_registrasi)
      ? String(r.tgl_registrasi).slice(0, 10)
      : startDate;
    const ageYears = computePatientAgeYears(
      r.umurdaftar,
      r.sttsumur,
      r.tgl_lahir,
      tglMasuk
    );
    const umurText =
      r.umurdaftar !== null && r.umurdaftar !== undefined && normalizeStr(r.sttsumur)
        ? `${r.umurdaftar} ${normalizeStr(r.sttsumur)}`
        : ageYears !== null
          ? `${ageYears} Th`
          : '-';

    const reportingUnit = resolveRalanReportingUnit(kdPoli, nmPoli, layanan);
    const dpjp = normalizeStr(r.nm_dokter) || '-';
    const icd = diagnosaMap.get(noRawat);

    const mandatoryDocs = getApplicableMandatorySettings(
      allSettings,
      'Ralan',
      kdPoli,
      kdPj,
      kategori
    );

    const filledDocNames: string[] = [];
    const missingDocNames: string[] = [];
    const docJenisLabel: 'Ralan' | 'IGD' = layanan === 'igd' ? 'IGD' : 'Ralan';

    for (const doc of mandatoryDocs) {
      const ok = doc.tables.some((t) => ralanPresence.get(t)?.has(noRawat));
      if (ok) filledDocNames.push(doc.nmDokumen);
      else missingDocNames.push(doc.nmDokumen);

      const docKey = `${docJenisLabel}::${doc.nmDokumen}`;
      const prevDoc = docCounterMap.get(docKey) ?? {
        nmDokumen: doc.nmDokumen,
        jenisRawat: docJenisLabel,
        totalWajib: 0,
        terisiCount: 0,
      };
      prevDoc.totalWajib += 1;
      if (ok) prevDoc.terisiCount += 1;
      docCounterMap.set(docKey, prevDoc);
    }

    const totalMandatory = mandatoryDocs.length;
    const filledCount = filledDocNames.length;
    const missingCount = missingDocNames.length;
    const completenessPct =
      totalMandatory > 0 ? round1((filledCount / totalMandatory) * 100) : 100;
    const isComplete = totalMandatory > 0 && filledCount === totalMandatory;

    const tglKembaliRM = isValidSqlDate(r.mutasi_kembali)
      ? String(r.mutasi_kembali).slice(0, 10)
      : undefined;

    patients.push({
      noRawat,
      noRM: normalizeStr(r.no_rkm_medis),
      namaPasien: normalizeStr(r.nm_pasien),
      jenisKelamin: r.jk === 'P' ? 'P' : 'L',
      umurText,
      layanan,
      kdUnit: kdPoli,
      nmUnitSimrs: nmPoli,
      reportingUnitId: reportingUnit.unitId,
      reportingUnitNama: reportingUnit.unitNama,
      tglMasuk,
      jamMasuk: normalizeStr(r.jam_reg),
      tglPulang: tglMasuk,
      tglKembaliRM,
      statusPulang: normalizeStr(r.stts) || 'Belum',
      kategori,
      kdPj,
      penjamin,
      dpjp,
      diagnosaKode: icd?.kode || '-',
      diagnosaNama: icd?.nama || '-',
      filledCount,
      totalMandatory,
      missingCount,
      completenessPct,
      isComplete,
      missingDocNames,
      filledDocNames,
    });
  }

  // 5. Build multi-dimension recaps (Unit, Doctor, Document, Penjamin)
  const overallSummary = buildServiceSummary(patients);
  const ranapSummary = buildServiceSummary(
    patients.filter((p) => p.layanan === 'ranap')
  );
  const rajalSummary = buildServiceSummary(
    patients.filter((p) => p.layanan === 'rajal')
  );
  const igdSummary = buildServiceSummary(
    patients.filter((p) => p.layanan === 'igd')
  );

  // Timeliness from mutasi_berkas.kembali (when available)
  const withReturnDate = patients.filter(
    (p) => Boolean(p.tglKembaliRM) && Boolean(p.tglPulang)
  );
  const onTimeCount = withReturnDate.filter((p) =>
    isReturnOnTime(p.tglPulang, p.tglKembaliRM!)
  ).length;
  const onTimeRate =
    withReturnDate.length > 0
      ? round1((onTimeCount / withReturnDate.length) * 100)
      : null;
  const avgReturnDays =
    withReturnDate.length > 0
      ? round1(
          withReturnDate.reduce(
            (sum, p) => sum + calculateReturnDays(p.tglPulang, p.tglKembaliRM!),
            0
          ) / withReturnDate.length
        )
      : null;

  // By Unit
  const unitAccMap = new Map<
    string,
    {
      layanan: KlpcmServiceType;
      unitId: string;
      unitNama: string;
      totalBerkas: number;
      lengkapCount: number;
      filledDocs: number;
      mandatoryDocs: number;
      returnChecked: number;
      returnOnTime: number;
    }
  >();

  for (const p of patients) {
    if (p.totalMandatory <= 0) continue;
    const key = `${p.layanan}::${p.reportingUnitId}`;
    const cur = unitAccMap.get(key) ?? {
      layanan: p.layanan,
      unitId: p.reportingUnitId,
      unitNama: p.reportingUnitNama,
      totalBerkas: 0,
      lengkapCount: 0,
      filledDocs: 0,
      mandatoryDocs: 0,
      returnChecked: 0,
      returnOnTime: 0,
    };
    cur.totalBerkas += 1;
    if (p.isComplete) cur.lengkapCount += 1;
    cur.filledDocs += p.filledCount;
    cur.mandatoryDocs += p.totalMandatory;
    if (p.tglKembaliRM && p.tglPulang) {
      cur.returnChecked += 1;
      if (isReturnOnTime(p.tglPulang, p.tglKembaliRM)) {
        cur.returnOnTime += 1;
      }
    }
    unitAccMap.set(key, cur);
  }

  const byUnit: RmeRecapUnitRow[] = Array.from(unitAccMap.values())
    .map((u) => {
      const klpcmCount = u.totalBerkas - u.lengkapCount;
      const docsFilledPct =
        u.mandatoryDocs > 0 ? round1((u.filledDocs / u.mandatoryDocs) * 100) : 0;
      return {
        layanan: u.layanan,
        unitId: u.unitId,
        unitNama: u.unitNama,
        totalBerkas: u.totalBerkas,
        lengkapCount: u.lengkapCount,
        klpcmCount,
        lengkapPct: round1((u.lengkapCount / u.totalBerkas) * 100),
        klpcmPct: round1((klpcmCount / u.totalBerkas) * 100),
        avgCompletenessPct: docsFilledPct,
        onTimeRate:
          u.returnChecked > 0
            ? round1((u.returnOnTime / u.returnChecked) * 100)
            : null,
      };
    })
    .sort(
      (a, b) =>
        b.klpcmCount - a.klpcmCount ||
        a.avgCompletenessPct - b.avgCompletenessPct ||
        b.totalBerkas - a.totalBerkas
    );

  // By Doctor
  const docAccMap = new Map<
    string,
    {
      namaDokter: string;
      totalBerkas: number;
      lengkapCount: number;
      filledDocs: number;
      mandatoryDocs: number;
    }
  >();
  for (const p of patients) {
    if (p.totalMandatory <= 0) continue;
    const key = p.dpjp || '-';
    const cur = docAccMap.get(key) ?? {
      namaDokter: key,
      totalBerkas: 0,
      lengkapCount: 0,
      filledDocs: 0,
      mandatoryDocs: 0,
    };
    cur.totalBerkas += 1;
    if (p.isComplete) cur.lengkapCount += 1;
    cur.filledDocs += p.filledCount;
    cur.mandatoryDocs += p.totalMandatory;
    docAccMap.set(key, cur);
  }

  const byDoctor: RmeRecapDoctorRow[] = Array.from(docAccMap.values())
    .map((d) => {
      const klpcmCount = d.totalBerkas - d.lengkapCount;
      const docsFilledPct =
        d.mandatoryDocs > 0 ? round1((d.filledDocs / d.mandatoryDocs) * 100) : 0;
      return {
        namaDokter: d.namaDokter,
        totalBerkas: d.totalBerkas,
        lengkapCount: d.lengkapCount,
        klpcmCount,
        lengkapPct: round1((d.lengkapCount / d.totalBerkas) * 100),
        klpcmPct: round1((klpcmCount / d.totalBerkas) * 100),
        avgCompletenessPct: docsFilledPct,
      };
    })
    .sort(
      (a, b) =>
        b.klpcmCount - a.klpcmCount ||
        a.avgCompletenessPct - b.avgCompletenessPct ||
        b.totalBerkas - a.totalBerkas
    );

  // By Document
  const byDocument: RmeRecapDocumentRow[] = Array.from(docCounterMap.values())
    .map((d) => {
      const belumCount = d.totalWajib - d.terisiCount;
      return {
        nmDokumen: d.nmDokumen,
        jenisRawat: d.jenisRawat,
        totalWajib: d.totalWajib,
        terisiCount: d.terisiCount,
        belumCount,
        kepatuhanPct:
          d.totalWajib > 0 ? round1((d.terisiCount / d.totalWajib) * 100) : 100,
        klpcmPct:
          d.totalWajib > 0 ? round1((belumCount / d.totalWajib) * 100) : 0,
      };
    })
    .sort((a, b) => b.belumCount - a.belumCount || a.kepatuhanPct - b.kepatuhanPct);

  // By Penjamin
  const pjAccMap = new Map<
    string,
    {
      kdPj: string;
      penjamin: string;
      totalBerkas: number;
      lengkapCount: number;
      filledDocs: number;
      mandatoryDocs: number;
    }
  >();
  for (const p of patients) {
    if (p.totalMandatory <= 0) continue;
    const key = p.kdPj || p.penjamin;
    const cur = pjAccMap.get(key) ?? {
      kdPj: p.kdPj,
      penjamin: p.penjamin,
      totalBerkas: 0,
      lengkapCount: 0,
      filledDocs: 0,
      mandatoryDocs: 0,
    };
    cur.totalBerkas += 1;
    if (p.isComplete) cur.lengkapCount += 1;
    cur.filledDocs += p.filledCount;
    cur.mandatoryDocs += p.totalMandatory;
    pjAccMap.set(key, cur);
  }

  const byPenjamin: RmeRecapPenjaminRow[] = Array.from(pjAccMap.values())
    .map((pj) => {
      const klpcmCount = pj.totalBerkas - pj.lengkapCount;
      const docsFilledPct =
        pj.mandatoryDocs > 0 ? round1((pj.filledDocs / pj.mandatoryDocs) * 100) : 0;
      return {
        kdPj: pj.kdPj,
        penjamin: pj.penjamin,
        totalBerkas: pj.totalBerkas,
        lengkapCount: pj.lengkapCount,
        klpcmCount,
        lengkapPct: round1((pj.lengkapCount / pj.totalBerkas) * 100),
        klpcmPct: round1((klpcmCount / pj.totalBerkas) * 100),
        avgCompletenessPct: docsFilledPct,
      };
    })
    .sort((a, b) => b.totalBerkas - a.totalBerkas);

  return {
    startDate,
    endDate,
    dateBasis,
    syncedAt: new Date().toISOString(),
    offline: false,
    kpis: {
      ...overallSummary,
      standarMutuTercapai:
        overallSummary.totalBerkas > 0 && overallSummary.klpcmPct < 5,
      onTimeRate,
      avgReturnDays,
      byService: {
        ranap: ranapSummary,
        rajal: rajalSummary,
        igd: igdSummary,
      },
    },
    patients,
    byUnit,
    byDoctor,
    byDocument,
    byPenjamin,
  };
}

/**
 * Computes lightweight monthly RME completeness trend across a list of period keys (`YYYY-MM`)
 * for Dashboard's `Rekap Tren: Kelengkapan KLPCM & BOR` SVG chart.
 */
export async function pullRmeMonthlyTrendFromSimrs(
  conn: Connection,
  periodKeys: string[]
): Promise<RmeMonthlyTrendPoint[]> {
  if (periodKeys.length === 0) return [];
  const sortedKeys = [...periodKeys].sort();
  const firstKey = sortedKeys[0];
  const lastKey = sortedKeys[sortedKeys.length - 1];
  const [lastYearStr, lastMonthStr] = lastKey.split('-');
  const lastDay = new Date(Number(lastYearStr), Number(lastMonthStr), 0).getDate();
  const startDate = `${firstKey}-01`;
  const endDate = `${lastKey}-${String(lastDay).padStart(2, '0')}`;

  const validTables = await getValidNoRawatTables(conn);
  const allSettings = await fetchActiveRmeSettings(conn, validTables);

  const [ranapRows, ralanRows] = await Promise.all([
    conn.query<RowDataPacket[]>(
      `SELECT ki.no_rawat, ki.tgl_keluar, b.kd_bangsal, rp.kd_pj
       FROM kamar_inap ki
       INNER JOIN kamar k ON ki.kd_kamar = k.kd_kamar
       INNER JOIN bangsal b ON k.kd_bangsal = b.kd_bangsal
       INNER JOIN reg_periksa rp ON ki.no_rawat = rp.no_rawat
       WHERE ki.tgl_keluar BETWEEN ? AND ?
         AND ki.tgl_keluar != '0000-00-00'
         AND ki.stts_pulang != 'Pindah Kamar'`,
      [startDate, endDate]
    ),
    conn.query<RowDataPacket[]>(
      `SELECT rp.no_rawat, rp.tgl_registrasi, rp.kd_poli, rp.kd_pj, rp.stts_daftar, rp.status_poli
       FROM reg_periksa rp
       WHERE rp.tgl_registrasi BETWEEN ? AND ?
         AND rp.status_lanjut = 'Ralan'
         AND rp.stts != 'Batal'`,
      [startDate, endDate]
    ),
  ]);

  const ranapMap = new Map<string, RowDataPacket>();
  for (const r of ranapRows[0]) {
    const nr = normalizeStr(r.no_rawat);
    if (nr && !ranapMap.has(nr)) ranapMap.set(nr, r);
  }
  const ralanMap = new Map<string, RowDataPacket>();
  for (const r of ralanRows[0]) {
    const nr = normalizeStr(r.no_rawat);
    if (nr && !ranapMap.has(nr) && !ralanMap.has(nr)) ralanMap.set(nr, r);
  }

  const ranapTables = Array.from(
    new Set(
      allSettings
        .filter((s) => s.jenisRawat === 'Ranap')
        .flatMap((s) => s.tables)
    )
  );
  const ralanTables = Array.from(
    new Set(
      allSettings
        .filter((s) => s.jenisRawat === 'Ralan')
        .flatMap((s) => s.tables)
    )
  );

  const [ranapPres, ralanPres] = await Promise.all([
    batchQueryTablePresence(conn, ranapTables, Array.from(ranapMap.keys())),
    batchQueryTablePresence(conn, ralanTables, Array.from(ralanMap.keys())),
  ]);

  const bucket = new Map<
    string,
    { total: number; lengkap: number; filledDocs: number; mandatoryDocs: number }
  >();
  for (const k of periodKeys) {
    bucket.set(k, { total: 0, lengkap: 0, filledDocs: 0, mandatoryDocs: 0 });
  }

  for (const r of ranapMap.values()) {
    const nr = normalizeStr(r.no_rawat);
    const pk = normalizeStr(r.tgl_keluar).slice(0, 7);
    const b = bucket.get(pk);
    if (!b) continue;
    const docs = getApplicableMandatorySettings(
      allSettings,
      'Ranap',
      normalizeStr(r.kd_bangsal),
      normalizeStr(r.kd_pj),
      'Semua'
    );
    if (docs.length === 0) continue;
    let filled = 0;
    for (const d of docs) {
      if (d.tables.some((t) => ranapPres.get(t)?.has(nr))) filled++;
    }
    b.total += 1;
    if (filled === docs.length) b.lengkap += 1;
    b.filledDocs += filled;
    b.mandatoryDocs += docs.length;
  }

  for (const r of ralanMap.values()) {
    const nr = normalizeStr(r.no_rawat);
    const pk = normalizeStr(r.tgl_registrasi).slice(0, 7);
    const b = bucket.get(pk);
    if (!b) continue;
    const kat = resolveRalanCategory(
      normalizeStr(r.stts_daftar),
      normalizeStr(r.status_poli)
    );
    const docs = getApplicableMandatorySettings(
      allSettings,
      'Ralan',
      normalizeStr(r.kd_poli),
      normalizeStr(r.kd_pj),
      kat
    );
    if (docs.length === 0) continue;
    let filled = 0;
    for (const d of docs) {
      if (d.tables.some((t) => ralanPres.get(t)?.has(nr))) filled++;
    }
    b.total += 1;
    if (filled === docs.length) b.lengkap += 1;
    b.filledDocs += filled;
    b.mandatoryDocs += docs.length;
  }

  return periodKeys.map((pk) => {
    const b = bucket.get(pk) ?? {
      total: 0,
      lengkap: 0,
      filledDocs: 0,
      mandatoryDocs: 0,
    };
    if (b.total === 0) {
      return {
        periodKey: pk,
        totalBerkas: 0,
        lengkapCount: 0,
        klpcmCount: 0,
        lengkapPct: null,
        avgCompletenessPct: null,
        filledDocsTotal: 0,
        mandatoryDocsTotal: 0,
        docsFilledPct: null,
      };
    }
    const docsFilledPct =
      b.mandatoryDocs > 0 ? round1((b.filledDocs / b.mandatoryDocs) * 100) : 0;
    return {
      periodKey: pk,
      totalBerkas: b.total,
      lengkapCount: b.lengkap,
      klpcmCount: b.total - b.lengkap,
      lengkapPct: round1((b.lengkap / b.total) * 100),
      avgCompletenessPct: docsFilledPct,
      filledDocsTotal: b.filledDocs,
      mandatoryDocsTotal: b.mandatoryDocs,
      docsFilledPct,
    };
  });
}

/**
 * Fetches full per-patient Status Data RME details — exact mirror of SIMRS Khanza
 * `StatusDataRMERanap` and `StatusDataRMERalan` dialogs!
 */
export async function fetchRmePatientDetailFromSimrs(
  conn: Connection,
  noRawat: string,
  layananHint?: KlpcmServiceType
): Promise<RmePatientDetailPayload> {
  const cleanNoRawat = noRawat.trim();
  const validTables = await getValidNoRawatTables(conn);

  const [regRows] = await conn.query<RowDataPacket[]>(
    `SELECT
       rp.no_rawat,
       rp.no_rkm_medis,
       p.nm_pasien,
       p.jk,
       rp.umurdaftar,
       rp.sttsumur,
       p.tgl_lahir,
       rp.tgl_registrasi,
       rp.jam_reg,
       rp.status_lanjut,
       rp.kd_poli,
       po.nm_poli,
       d.nm_dokter,
       rp.kd_pj,
       pj.png_jawab,
       rp.stts_daftar,
       rp.status_poli,
       rp.stts
     FROM reg_periksa rp
     INNER JOIN pasien p ON rp.no_rkm_medis = p.no_rkm_medis
     LEFT JOIN poliklinik po ON rp.kd_poli = po.kd_poli
     LEFT JOIN dokter d ON rp.kd_dokter = d.kd_dokter
     LEFT JOIN penjab pj ON rp.kd_pj = pj.kd_pj
     WHERE rp.no_rawat = ?
     LIMIT 1`,
    [cleanNoRawat]
  );

  if (regRows.length === 0) {
    throw new Error(`Data kunjungan No. Rawat ${cleanNoRawat} tidak ditemukan di SIMRS.`);
  }

  const reg = regRows[0];
  const isRanap =
    layananHint === 'ranap' ||
    (layananHint === undefined && normalizeStr(reg.status_lanjut) === 'Ranap');

  const kdPoli = normalizeStr(reg.kd_poli);
  const nmPoli = normalizeStr(reg.nm_poli);
  const layanan: KlpcmServiceType = isRanap
    ? 'ranap'
    : classifyRalanService(kdPoli, nmPoli);
  const jenisRawat: 'Ranap' | 'Ralan' = isRanap ? 'Ranap' : 'Ralan';

  const jkLabel = reg.jk === 'P' ? 'Perempuan' : 'Laki-laki';
  const umurText =
    reg.umurdaftar !== null && reg.umurdaftar !== undefined && normalizeStr(reg.sttsumur)
      ? `${reg.umurdaftar} ${normalizeStr(reg.sttsumur)}`
      : '-';
  const kdPj = normalizeStr(reg.kd_pj);
  const penjamin = normalizeStr(reg.png_jawab) || kdPj || '-';

  let kdUnit = kdPoli;
  let ruangAtauPoliLabel = nmPoli || '-';
  let kamarKelasLabel: string | undefined;
  let tglMasukLabel = `${normalizeStr(reg.tgl_registrasi)} ${normalizeStr(reg.jam_reg)} WIB`.trim();
  let statusPulangRaw = normalizeStr(reg.stts) || 'Belum';
  let dpjpUtama = normalizeStr(reg.nm_dokter) || '-';
  let kategori: RmeVisitCategory = 'Semua';

  if (isRanap) {
    const [kamarRows] = await conn.query<RowDataPacket[]>(
      `SELECT ki.kd_kamar, b.kd_bangsal, b.nm_bangsal, k.kelas, ki.tgl_masuk, ki.jam_masuk, ki.stts_pulang
       FROM kamar_inap ki
       INNER JOIN kamar k ON ki.kd_kamar = k.kd_kamar
       INNER JOIN bangsal b ON k.kd_bangsal = b.kd_bangsal
       WHERE ki.no_rawat = ?
       ORDER BY ki.tgl_masuk DESC, ki.jam_masuk DESC
       LIMIT 1`,
      [cleanNoRawat]
    );

    if (kamarRows.length > 0) {
      const km = kamarRows[0];
      kdUnit = normalizeStr(km.kd_bangsal);
      ruangAtauPoliLabel = normalizeStr(km.nm_bangsal) || '-';
      const kdKamar = normalizeStr(km.kd_kamar);
      const kelas = normalizeStr(km.kelas);
      if (kdKamar && kdKamar !== '-') {
        kamarKelasLabel = `${kdKamar}${kelas ? ` / ${kelas}` : ''}`;
      }
      tglMasukLabel = `${normalizeStr(km.tgl_masuk)} ${normalizeStr(km.jam_masuk)} WIB`.trim();
      statusPulangRaw =
        normalizeStr(km.stts_pulang) && normalizeStr(km.stts_pulang) !== '-'
          ? normalizeStr(km.stts_pulang)
          : 'Belum Pulang';
    } else if (validTables.has('ranap_gabung')) {
      // Mother-baby rooming-in fallback (matching StatusDataRMERanap)
      try {
        const [gbRows] = await conn.query<RowDataPacket[]>(
          `SELECT no_rawat FROM ranap_gabung WHERE no_rawat2 = ? LIMIT 1`,
          [cleanNoRawat]
        );
        const ibuNoRawat = normalizeStr(gbRows[0]?.no_rawat);
        if (ibuNoRawat) {
          const [ibuKm] = await conn.query<RowDataPacket[]>(
            `SELECT ki.kd_kamar, b.kd_bangsal, b.nm_bangsal, k.kelas, ki.tgl_masuk, ki.jam_masuk, ki.stts_pulang
             FROM kamar_inap ki
             INNER JOIN kamar k ON ki.kd_kamar = k.kd_kamar
             INNER JOIN bangsal b ON k.kd_bangsal = b.kd_bangsal
             WHERE ki.no_rawat = ?
             ORDER BY ki.tgl_masuk DESC, ki.jam_masuk DESC
             LIMIT 1`,
            [ibuNoRawat]
          );
          if (ibuKm.length > 0) {
            const km = ibuKm[0];
            kdUnit = normalizeStr(km.kd_bangsal);
            ruangAtauPoliLabel = `${normalizeStr(km.nm_bangsal)} - RAWAT GABUNG`;
            kamarKelasLabel = `${normalizeStr(km.kd_kamar)} / ${normalizeStr(km.kelas)}`;
            tglMasukLabel = `${normalizeStr(km.tgl_masuk)} ${normalizeStr(km.jam_masuk)} WIB`.trim();
            statusPulangRaw =
              normalizeStr(km.stts_pulang) && normalizeStr(km.stts_pulang) !== '-'
                ? normalizeStr(km.stts_pulang)
                : 'Belum Pulang';
          }
        }
      } catch {
        // Optional rooming-in check
      }
    }

    try {
      const [dpjpRows] = await conn.query<RowDataPacket[]>(
        `SELECT d.nm_dokter
         FROM dpjp_ranap dr
         INNER JOIN dokter d ON dr.kd_dokter = d.kd_dokter
         WHERE dr.no_rawat = ?
         LIMIT 1`,
        [cleanNoRawat]
      );
      if (dpjpRows.length > 0 && normalizeStr(dpjpRows[0].nm_dokter)) {
        dpjpUtama = normalizeStr(dpjpRows[0].nm_dokter);
      }
    } catch {
      // Fallback to dokter_reg
    }
  } else {
    kategori = resolveRalanCategory(
      normalizeStr(reg.stts_daftar),
      normalizeStr(reg.status_poli)
    );
  }

  const allSettings = await fetchActiveRmeSettings(conn, validTables, jenisRawat);
  const mandatorySettings = getApplicableMandatorySettings(
    allSettings,
    jenisRawat,
    kdUnit,
    kdPj,
    kategori
  );

  // Collect all tables we need to count for this single no_rawat
  const catalog = isRanap ? RANAP_SUPPORTING_CATALOG : RALAN_SUPPORTING_CATALOG;
  const tablesToCheck = new Set<string>();
  for (const st of mandatorySettings) {
    for (const t of st.tables) tablesToCheck.add(t);
  }
  for (const spec of catalog) {
    for (const t of spec.tables) {
      if (validTables.has(t)) tablesToCheck.add(t);
    }
  }

  // Count rows in parallel for this patient (matching StatusDataRMERanap.cekAdaData)
  const tableCounts = new Map<string, number>();
  await Promise.all(
    Array.from(tablesToCheck).map(async (tbl) => {
      if (!SAFE_TABLE_RE.test(tbl) || !validTables.has(tbl)) return;
      try {
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(no_rawat) AS cnt FROM \`${tbl}\` WHERE no_rawat = ?`,
          [cleanNoRawat]
        );
        tableCounts.set(tbl, Number(rows[0]?.cnt ?? 0));
      } catch {
        tableCounts.set(tbl, 0);
      }
    })
  );

  // Classify Mandatory Docs into Missing vs Filled (Verified)
  const mandatoryTableUnion = new Set<string>();
  const missingMandatory: RmePatientDetailItem[] = [];
  const filledMandatory: RmePatientDetailItem[] = [];

  for (const st of mandatorySettings) {
    for (const t of st.tables) mandatoryTableUnion.add(t);
    const matchedTables = st.tables.filter((t) => (tableCounts.get(t) ?? 0) > 0);
    if (matchedTables.length > 0) {
      filledMandatory.push({
        id: `mandatory-${st.id}`,
        nmDokumen: st.nmDokumen,
        statusText: 'Terisi (Wajib)',
        isMandatory: true,
        isFilled: true,
        previewKey: matchedTables[0],
        matchedTables,
      });
    } else {
      missingMandatory.push({
        id: `mandatory-${st.id}`,
        nmDokumen: st.nmDokumen,
        statusText: 'Belum Diisi',
        isMandatory: true,
        isFilled: false,
        previewKey: st.tables[0] || '',
        matchedTables: [],
        prioritasText: isRanap
          ? 'Wajib Sebelum Pasien Pulang'
          : 'Wajib Diisi (KLPCM)',
      });
    }
  }

  // Build Table 3: Supporting Docs (populated docs NOT already covered as mandatory!)
  const supportingDocs: RmePatientDetailItem[] = [];
  for (const spec of catalog) {
    // Skip if ANY table of this supporting item is already listed as a mandatory requirement
    const overlapsMandatory = spec.tables.some((t) => mandatoryTableUnion.has(t));
    if (overlapsMandatory) continue;

    let totalRows = 0;
    const matchedTables: string[] = [];
    for (const t of spec.tables) {
      const cnt = tableCounts.get(t) ?? 0;
      if (cnt > 0) {
        totalRows += cnt;
        matchedTables.push(t);
      }
    }
    if (totalRows <= 0) continue;

    const statusText =
      spec.unitLabel === 'Terisi'
        ? totalRows > 1
          ? `${totalRows} Terisi`
          : 'Terisi'
        : `${totalRows} ${spec.unitLabel}`;

    supportingDocs.push({
      id: `support-${spec.key}`,
      nmDokumen: spec.label,
      statusText,
      isMandatory: false,
      isFilled: true,
      previewKey: spec.key,
      matchedTables,
    });
  }

  const totalMandatory = mandatorySettings.length;
  const filledCount = filledMandatory.length;
  const missingCount = missingMandatory.length;
  const completenessPct =
    totalMandatory > 0 ? round1((filledCount / totalMandatory) * 100) : 100;
  const isComplete = totalMandatory > 0 && missingCount === 0;
  const statusBadge = mapStatusPulangBadge(layanan, statusPulangRaw);

  const verificationMessage = !totalMandatory
    ? 'Belum ada mapping dokumen wajib untuk unit/penjamin ini di tabel rme_setting_kelengkapan.'
    : isComplete
      ? isRanap
        ? 'BERKAS LENGKAP. SIAP UNTUK VERIFIKASI DISCHARGE, PENUTUPAN BILLING, DAN KLAIM BPJS RAWAT INAP.'
        : 'BERKAS LENGKAP. MEMENUHI STANDAR MUTU KELENGKAPAN RME RAWAT JALAN / IGD.'
      : isRanap
        ? `PERINGATAN: Dokumen wajib masih kurang (${missingCount} KLPCM). Mohon lengkapi catatan medis sebelum pasien pulang / berkas klaim diajukan.`
        : `PERINGATAN: Dokumen wajib masih kurang (${missingCount} KLPCM). Mohon DPJP / perawat melengkapi dokumen RME kunjungan ini.`;

  return {
    noRawat: cleanNoRawat,
    layanan,
    header: {
      noRawat: cleanNoRawat,
      noRM: normalizeStr(reg.no_rkm_medis),
      namaPasien: normalizeStr(reg.nm_pasien),
      jenisKelaminLabel: jkLabel,
      umurText,
      tglMasukLabel,
      ruangAtauPoliLabel,
      kamarKelasLabel,
      statusPulangLabel: statusBadge.label,
      statusPulangTone: statusBadge.tone,
      dpjpUtama,
      penjamin,
      kdPj,
      ...(isRanap
        ? {}
        : {
            statusPasienRs:
              normalizeStr(reg.stts_daftar).toLowerCase() === 'baru'
                ? 'PASIEN BARU'
                : 'PASIEN LAMA',
            statusKunjungan:
              normalizeStr(reg.status_poli).toLowerCase() === 'baru'
                ? 'KUNJUNGAN BARU'
                : 'KUNJUNGAN LAMA',
            kategoriLabel: labelRalanCategory(kategori),
          }),
    },
    summary: {
      filledCount,
      totalMandatory,
      missingCount,
      completenessPct,
      isComplete,
      hasMapping: totalMandatory > 0,
    },
    missingMandatory,
    filledMandatory,
    supportingDocs,
    verificationMessage,
    loadedAt: new Date().toISOString(),
  };
}

/**
 * Fetches structured document preview for the `👁 Lihat` button in Status Data RME.
 * Supports rich domain-formatted previews for all key SIMRS RME tables plus an automatic
 * generic table renderer so every single document preview works seamlessly.
 */
export async function fetchRmeDocumentPreviewFromSimrs(
  conn: Connection,
  noRawat: string,
  previewKey: string,
  layanan: KlpcmServiceType = 'ranap'
): Promise<RmeDocumentPreviewPayload> {
  const cleanNoRawat = noRawat.trim();
  const cleanKey = previewKey.trim().toLowerCase();
  const isRanap = layanan === 'ranap';
  const validTables = await getValidNoRawatTables(conn);

  const kvSection = (
    heading: string,
    pairs: Array<[string, unknown, ('green' | 'blue' | 'red' | 'amber' | 'slate')?]>
  ): RmePreviewSection => ({
    heading,
    type: 'kv',
    rows: pairs
      .map(([label, rawVal, badgeTone]) => ({
        label,
        value: normalizeStr(rawVal) || '-',
        ...(badgeTone ? { badgeTone } : {}),
      }))
      .filter((r) => r.value !== ''),
  });

  // 1. Surat Persetujuan Umum (General Consent)
  if (cleanKey === 'surat_persetujuan_umum' && validTables.has('surat_persetujuan_umum')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT spu.*, IFNULL(pt.nama, '-') AS nm_petugas
       FROM surat_persetujuan_umum spu
       LEFT JOIN petugas pt ON spu.nip = pt.nip
       WHERE spu.no_rawat = ?
       LIMIT 1`,
      [cleanNoRawat]
    );
    const r = rows[0];
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Surat Persetujuan Umum (General Consent)',
      recordCount: rows.length,
      sections: r
        ? [
            kvSection('IDENTITAS SURAT PERSETUJUAN', [
              ['No. Surat', r.no_surat, 'blue'],
              ['Tanggal Persetujuan', r.tanggal],
              ['Petugas Admisi', r.nm_petugas],
            ]),
            kvSection('DATA PENANGGUNG JAWAB', [
              ['Nama Penanggung Jawab', r.nama_pj],
              [
                'Umur / Jenis Kelamin PJ',
                `${normalizeStr(r.umur_pj) || '-'} / ${r.jkpj === 'L' ? 'Laki-laki' : 'Perempuan'}`,
              ],
              ['No. KTP / Identitas PJ', r.no_ktppj],
              ['Hubungan / Bertindak Atas', r.bertindak_atas],
              ['No. Telp / HP PJ', r.no_telp],
              ['Pengobatan Kepada', r.pengobatan_kepada],
              ['Nilai / Kepercayaan Khusus', r.nilai_kepercayaan],
            ]),
          ]
        : [],
    };
  }

  // 2. Bridging SEP BPJS
  if (cleanKey === 'bridging_sep' && validTables.has('bridging_sep')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM bridging_sep WHERE no_rawat = ? ORDER BY jnspelayanan DESC`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Bridging SEP BPJS',
      recordCount: rows.length,
      sections: rows.map((r, i) =>
        kvSection(
          rows.length > 1 ? `DATA SEP BPJS #${i + 1}` : 'DATA SEP BPJS',
          [
            ['No. SEP', r.no_sep, 'blue'],
            ['Tanggal SEP', r.tglsep],
            ['No. Kartu BPJS', r.no_kartu],
            ['Nama Peserta', r.nama_pasien],
            [
              'Jenis Pelayanan',
              r.jnspelayanan === '1' ? 'Rawat Inap (1)' : 'Rawat Jalan (2)',
              'green',
            ],
            ['Kelas Hak / Rawat', `Kelas ${normalizeStr(r.klsrawat) || '-'}`],
            ['Diagnosa Awal', `${normalizeStr(r.diagawal)} - ${normalizeStr(r.nmdiagnosaawal)}`],
            ['Poli / Tujuan', normalizeStr(r.nmpolitujuan) || '-'],
            ['DPJP Pelayanan', normalizeStr(r.nmdpdjp) || '-'],
            ['Asal Rujukan', normalizeStr(r.nmppkrujukan) || '-'],
            ['Catatan', normalizeStr(r.catatan) || '-'],
          ]
        )
      ),
    };
  }

  // 3. SPRI BPJS
  if (cleanKey === 'bridging_surat_pri_bpjs' && validTables.has('bridging_surat_pri_bpjs')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT sp.*, rp.no_rkm_medis, p.nm_pasien, p.tgl_lahir, p.jk
       FROM bridging_surat_pri_bpjs sp
       INNER JOIN reg_periksa rp ON sp.no_rawat = rp.no_rawat
       INNER JOIN pasien p ON rp.no_rkm_medis = p.no_rkm_medis
       WHERE sp.no_rawat = ?
       LIMIT 1`,
      [cleanNoRawat]
    );
    const r = rows[0];
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Surat Perintah Rawat Inap (SPRI BPJS)',
      recordCount: rows.length,
      sections: r
        ? [
            kvSection('SURAT PERINTAH RAWAT INAP (SPRI BPJS)', [
              ['No. Surat SPRI', r.no_surat, 'blue'],
              ['No. Kartu BPJS', r.no_kartu],
              ['Pasien', `${normalizeStr(r.nm_pasien)} (RM: ${normalizeStr(r.no_rkm_medis)})`],
              ['Tanggal Surat', r.tgl_surat],
              ['Tanggal Rencana Ranap', r.tgl_rencana, 'green'],
              ['Dokter Pengirim', r.nm_dokter_bpjs],
              ['Poli Spesialis', r.nm_poli_bpjs],
              ['Diagnosa', r.diagnosa],
            ]),
          ]
        : [],
    };
  }

  // 4. CPPT / SOAP Rawat Inap & Rawat Jalan
  if (
    (cleanKey === 'pemeriksaan_ranap' || cleanKey === 'pemeriksaan_ralan') &&
    validTables.has(cleanKey)
  ) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT pr.*, pg.nama AS nama_petugas, pg.jbtn
       FROM \`${cleanKey}\` pr
       LEFT JOIN pegawai pg ON pr.nip = pg.nik
       WHERE pr.no_rawat = ?
       ORDER BY pr.tgl_perawatan DESC, pr.jam_rawat DESC
       LIMIT 40`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title:
        cleanKey === 'pemeriksaan_ranap'
          ? 'CPPT / SOAPIE Rawat Inap'
          : 'SOAP / CPPT Rawat Jalan',
      subtitle: `${rows.length} catatan pemeriksaan terintegrasi`,
      recordCount: rows.length,
      sections: [
        {
          heading: 'RIWAYAT CATATAN PERKEMBANGAN PASIEN TERINTEGRASI (CPPT)',
          type: 'table',
          columns: [
            'Waktu & Petugas',
            'TTV (TD / Nadi / RR / Suhu / SpO2)',
            'Subjektif (S) & Objektif (O)',
            'Asesmen (A) & Planning (P)',
            'Instruksi / Evaluasi',
          ],
          tableRows: rows.map((r) => [
            `${normalizeStr(r.tgl_perawatan)} ${normalizeStr(r.jam_rawat)}\n${normalizeStr(r.nama_petugas) || normalizeStr(r.nip)}${normalizeStr(r.jbtn) ? ` (${normalizeStr(r.jbtn)})` : ''}`,
            `TD: ${normalizeStr(r.tensi) || '-'} · N: ${normalizeStr(r.nadi) || '-'} · RR: ${normalizeStr(r.respirasi) || '-'} · S: ${normalizeStr(r.suhu_tubuh) || '-'}°C · SpO2: ${normalizeStr(r.spo2) || '-'}%`,
            `S: ${normalizeStr(r.keluhan) || '-'}\nO: ${normalizeStr(r.pemeriksaan) || '-'}`,
            `A: ${normalizeStr(r.penilaian) || '-'}\nP: ${normalizeStr(r.rtl) || '-'}`,
            `I: ${normalizeStr(r.instruksi) || '-'}\nE: ${normalizeStr(r.evaluasi) || '-'}`,
          ]),
        },
      ],
    };
  }

  // 5. Diagnosa ICD-10
  if (cleanKey === 'diagnosa_pasien' && validTables.has('diagnosa_pasien')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT dp.kd_penyakit, pen.nm_penyakit, dp.status, dp.prioritas, dp.status_penyakit
       FROM diagnosa_pasien dp
       LEFT JOIN penyakit pen ON dp.kd_penyakit = pen.kd_penyakit
       WHERE dp.no_rawat = ?
       ORDER BY dp.prioritas ASC`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: isRanap ? 'Diagnosa ICD-10 (Rawat Inap)' : 'Diagnosa ICD-10',
      recordCount: rows.length,
      sections: [
        {
          heading: 'DAFTAR DIAGNOSA PASIEN (ICD-10)',
          type: 'table',
          columns: ['Prioritas', 'Kode ICD-10', 'Nama Penyakit / Diagnosa', 'Status', 'Kategori'],
          tableRows: rows.map((r) => [
            Number(r.prioritas) === 1 ? 'Utama (1)' : `Sekunder (${r.prioritas})`,
            normalizeStr(r.kd_penyakit),
            normalizeStr(r.nm_penyakit) || '-',
            normalizeStr(r.status) || '-',
            normalizeStr(r.status_penyakit) || '-',
          ]),
        },
      ],
    };
  }

  // 6. Prosedur ICD-9 CM
  if (cleanKey === 'prosedur_pasien' && validTables.has('prosedur_pasien')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT pp.kode, icd9.deskripsi_panjang, pp.status, pp.prioritas
       FROM prosedur_pasien pp
       LEFT JOIN icd9 ON pp.kode = icd9.kode
       WHERE pp.no_rawat = ?
       ORDER BY pp.prioritas ASC`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Prosedur ICD-9 CM',
      recordCount: rows.length,
      sections: [
        {
          heading: 'DAFTAR PROSEDUR / TINDAKAN (ICD-9 CM)',
          type: 'table',
          columns: ['Prioritas', 'Kode ICD-9', 'Deskripsi Prosedur', 'Status'],
          tableRows: rows.map((r) => [
            String(r.prioritas ?? '-'),
            normalizeStr(r.kode),
            normalizeStr(r.deskripsi_panjang) || '-',
            normalizeStr(r.status) || '-',
          ]),
        },
      ],
    };
  }

  // 7. Billing
  if (cleanKey === 'billing' && validTables.has('billing')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT no, nm_perawatan, biaya, jumlah, tambahan, totalbiaya, status
       FROM billing WHERE no_rawat = ? ORDER BY noindex ASC`,
      [cleanNoRawat]
    );
    const grandTotal = rows.reduce((sum, r) => sum + (Number(r.totalbiaya) || 0), 0);
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: isRanap ? 'Billing & Rincian Tagihan Ranap' : 'Biaya & Perawatan (Billing)',
      subtitle: `Total Tagihan: ${formatRupiah(grandTotal)}`,
      recordCount: rows.length,
      sections: [
        {
          heading: 'RINCIAN TAGIHAN / BILLING',
          type: 'table',
          columns: ['Kategori', 'Uraian Perawatan / Item', 'Biaya Satuan', 'Qty', 'Total Biaya'],
          tableRows: [
            ...rows
              .filter((r) => normalizeStr(r.nm_perawatan) || Number(r.totalbiaya) > 0)
              .map((r) => [
                normalizeStr(r.no) || '-',
                normalizeStr(r.nm_perawatan) || '-',
                formatRupiah(r.biaya),
                normalizeStr(r.jumlah) || '1',
                formatRupiah(r.totalbiaya),
              ]),
            ['TOTAL', 'JUMLAH KESELURUHAN TAGIHAN', '', '', formatRupiah(grandTotal)],
          ],
        },
      ],
    };
  }

  // 8. Resume Medis Pulang Ranap / Ralan
  if (
    (cleanKey === 'resume_pasien_ranap' || cleanKey === 'resume_pasien') &&
    validTables.has(cleanKey)
  ) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT rs.*, IFNULL(d.nm_dokter, '-') AS nm_dokter
       FROM \`${cleanKey}\` rs
       LEFT JOIN dokter d ON rs.kd_dokter = d.kd_dokter
       WHERE rs.no_rawat = ?
       LIMIT 1`,
      [cleanNoRawat]
    );
    const r = rows[0];
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title:
        cleanKey === 'resume_pasien_ranap'
          ? 'Resume Medis Pasien Pulang (Rawat Inap)'
          : 'Resume Pasien Rawat Jalan',
      recordCount: rows.length,
      sections: r
        ? [
            kvSection('RINGKASAN MEDIS', [
              ['DPJP Penanggung Jawab', r.nm_dokter, 'blue'],
              ['Diagnosa Awal', r.diagnosa_awal],
              ['Alasan Dirawat', r.alasan],
              ['Keluhan Utama', r.keluhan_utama],
              ['Pemeriksaan Fisik', r.pemeriksaan_fisik],
              ['Jalannya Penyakit', r.jalannya_penyakit],
              ['Pemeriksaan Penunjang', r.pemeriksaan_penunjang],
              ['Hasil Laboratorium', r.hasil_laborat],
              ['Tindakan / Operasi', r.tindakan_dan_operasi],
              ['Obat Selama Dirawat', r.obat_di_rs],
              ['Diagnosa Utama', `${normalizeStr(r.kd_diagnosa_utama)} - ${normalizeStr(r.diagnosa_utama)}`, 'green'],
              ['Diagnosa Sekunder 1', `${normalizeStr(r.kd_diagnosa_sekunder)} ${normalizeStr(r.diagnosa_sekunder)}`],
              ['Prosedur Utama', `${normalizeStr(r.kd_prosedur_utama)} ${normalizeStr(r.prosedur_utama)}`],
              ['Keadaan / Cara Keluar', `${normalizeStr(r.keadaan)} / ${normalizeStr(r.cara_keluar)}`],
              ['Obat Pulang', r.obat_pulang],
              ['Kontrol & Edukasi', `${normalizeStr(r.kontrol)} · ${normalizeStr(r.edukasi)}`],
            ]),
          ]
        : [],
    };
  }

  // 9. Pemeriksaan Laboratorium
  if (cleanKey === 'periksa_lab') {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT tl.Pemeriksaan AS nama_pemeriksaan, dpl.nilai, tl.satuan, dpl.nilai_rujukan, dpl.keterangan, dpl.tgl_periksa, dpl.jam
       FROM detail_periksa_lab dpl
       INNER JOIN template_laboratorium tl ON dpl.id_template = tl.id_template
       WHERE dpl.no_rawat = ?
       ORDER BY dpl.tgl_periksa DESC, dpl.jam DESC`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Pemeriksaan Laboratorium & Hasil',
      recordCount: rows.length,
      sections: [
        {
          heading: 'HASIL PEMERIKSAAN LABORATORIUM',
          type: 'table',
          columns: ['Tanggal / Jam', 'Parameter Pemeriksaan', 'Hasil', 'Satuan', 'Nilai Rujukan', 'Ket'],
          tableRows: rows.map((r) => [
            `${normalizeStr(r.tgl_periksa)} ${normalizeStr(r.jam)}`,
            normalizeStr(r.nama_pemeriksaan),
            normalizeStr(r.nilai) || '-',
            normalizeStr(r.satuan) || '-',
            normalizeStr(r.nilai_rujukan) || '-',
            normalizeStr(r.keterangan) || '-',
          ]),
        },
      ],
    };
  }

  // 10. Pemeriksaan Radiologi
  if (cleanKey === 'periksa_radiologi') {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT jpr.nm_perawatan, hr.hasil, pr.tgl_periksa, pr.jam, IFNULL(d.nm_dokter, '-') AS dokter_rad
       FROM periksa_radiologi pr
       INNER JOIN jns_perawatan_radiologi jpr ON pr.kd_jenis_prw = jpr.kd_jenis_prw
       LEFT JOIN hasil_radiologi hr ON pr.no_rawat = hr.no_rawat AND pr.tgl_periksa = hr.tgl_periksa AND pr.jam = hr.jam
       LEFT JOIN dokter d ON pr.kd_dokter = d.kd_dokter
       WHERE pr.no_rawat = ?
       ORDER BY pr.tgl_periksa DESC, pr.jam DESC`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Pemeriksaan Radiologi & Expertise',
      recordCount: rows.length,
      sections: [
        {
          heading: 'HASIL PEMERIKSAAN RADIOLOGI',
          type: 'table',
          columns: ['Tanggal / Jam', 'Pemeriksaan', 'Dokter Radiologi', 'Expertise / Hasil'],
          tableRows: rows.map((r) => [
            `${normalizeStr(r.tgl_periksa)} ${normalizeStr(r.jam)}`,
            normalizeStr(r.nm_perawatan),
            normalizeStr(r.dokter_rad),
            normalizeStr(r.hasil) || '(Menunggu bacaan radiologi)',
          ]),
        },
      ],
    };
  }

  // 11. Resep Obat
  if (cleanKey === 'resep_obat') {
    const [resepRows] = await conn.query<RowDataPacket[]>(
      `SELECT ro.no_resep, ro.tgl_peresepan, ro.jam_peresepan, IFNULL(d.nm_dokter, '-') AS nm_dokter,
              db.nama_brng, rd.jml, rd.aturan_pakai
       FROM resep_obat ro
       LEFT JOIN dokter d ON ro.kd_dokter = d.kd_dokter
       LEFT JOIN resep_dokter rd ON ro.no_resep = rd.no_resep
       LEFT JOIN databarang db ON rd.kode_brng = db.kode_brng
       WHERE ro.no_rawat = ?
       ORDER BY ro.tgl_peresepan DESC, ro.jam_peresepan DESC
       LIMIT 80`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Resep & Terapi Obat',
      recordCount: resepRows.length,
      sections: [
        {
          heading: 'DAFTAR RESEP DOKTER & OBAT',
          type: 'table',
          columns: ['No. Resep & Tanggal', 'Dokter', 'Nama Obat', 'Jml', 'Aturan Pakai'],
          tableRows: resepRows.map((r) => [
            `${normalizeStr(r.no_resep)} (${normalizeStr(r.tgl_peresepan)} ${normalizeStr(r.jam_peresepan)})`,
            normalizeStr(r.nm_dokter),
            normalizeStr(r.nama_brng) || '(Racikan / Lihat detail farmasi)',
            normalizeStr(r.jml) || '-',
            normalizeStr(r.aturan_pakai) || '-',
          ]),
        },
      ],
    };
  }

  // 12. Tindakan Ranap / Ralan
  if (cleanKey === 'tindakan_ranap' || cleanKey === 'tindakan_ralan') {
    const isInap = cleanKey === 'tindakan_ranap';
    const tblDr = isInap ? 'rawat_inap_dr' : 'rawat_jl_dr';
    const tblPr = isInap ? 'rawat_inap_pr' : 'rawat_jl_pr';
    const tblDrPr = isInap ? 'rawat_inap_drpr' : 'rawat_jl_drpr';
    const tblJns = isInap ? 'jns_perawatan_inap' : 'jns_perawatan';

    const [drRows, prRows, drprRows] = await Promise.all([
      conn.query<RowDataPacket[]>(
        `SELECT t.tgl_perawatan, t.jam_rawat, j.nm_perawatan, d.nm_dokter AS pelaksana, t.biaya_rawat
         FROM \`${tblDr}\` t
         INNER JOIN \`${tblJns}\` j ON t.kd_jenis_prw = j.kd_jenis_prw
         INNER JOIN dokter d ON t.kd_dokter = d.kd_dokter
         WHERE t.no_rawat = ?`,
        [cleanNoRawat]
      ),
      conn.query<RowDataPacket[]>(
        `SELECT t.tgl_perawatan, t.jam_rawat, j.nm_perawatan, pt.nama AS pelaksana, t.biaya_rawat
         FROM \`${tblPr}\` t
         INNER JOIN \`${tblJns}\` j ON t.kd_jenis_prw = j.kd_jenis_prw
         INNER JOIN petugas pt ON t.nip = pt.nip
         WHERE t.no_rawat = ?`,
        [cleanNoRawat]
      ),
      conn.query<RowDataPacket[]>(
        `SELECT t.tgl_perawatan, t.jam_rawat, j.nm_perawatan, CONCAT(d.nm_dokter, ' / ', pt.nama) AS pelaksana, t.biaya_rawat
         FROM \`${tblDrPr}\` t
         INNER JOIN \`${tblJns}\` j ON t.kd_jenis_prw = j.kd_jenis_prw
         INNER JOIN dokter d ON t.kd_dokter = d.kd_dokter
         INNER JOIN petugas pt ON t.nip = pt.nip
         WHERE t.no_rawat = ?`,
        [cleanNoRawat]
      ),
    ]);

    const combined = [...drRows[0], ...prRows[0], ...drprRows[0]].sort((a, b) =>
      `${b.tgl_perawatan} ${b.jam_rawat}`.localeCompare(`${a.tgl_perawatan} ${a.jam_rawat}`)
    );

    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: isInap ? 'Tindakan & Visite Rawat Inap' : 'Tindakan Medis Rawat Jalan',
      recordCount: combined.length,
      sections: [
        {
          heading: 'DAFTAR TINDAKAN & VISITE',
          type: 'table',
          columns: ['Tanggal / Jam', 'Nama Tindakan / Visite', 'Pelaksana', 'Tarif'],
          tableRows: combined.map((r) => [
            `${normalizeStr(r.tgl_perawatan)} ${normalizeStr(r.jam_rawat)}`,
            normalizeStr(r.nm_perawatan),
            normalizeStr(r.pelaksana),
            formatRupiah(r.biaya_rawat),
          ]),
        },
      ],
    };
  }

  // 13. Berkas Digital Perawatan
  if (cleanKey === 'berkas_digital_perawatan' && validTables.has('berkas_digital_perawatan')) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT bdp.kode, IFNULL(mbd.nama, bdp.kode) AS nama_berkas, bdp.lokasi_file
       FROM berkas_digital_perawatan bdp
       LEFT JOIN master_berkas_digital mbd ON bdp.kode = mbd.kode
       WHERE bdp.no_rawat = ?`,
      [cleanNoRawat]
    );
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: 'Berkas Digital Perawatan (PDF / Scan)',
      recordCount: rows.length,
      sections: [
        {
          heading: 'DAFTAR BERKAS DIGITAL TERUNGGAH DI SIMRS',
          type: 'table',
          columns: ['Kode', 'Jenis Berkas Digital', 'Lokasi File SIMRS'],
          tableRows: rows.map((r) => [
            normalizeStr(r.kode),
            normalizeStr(r.nama_berkas),
            normalizeStr(r.lokasi_file),
          ]),
        },
      ],
    };
  }

  // 14. Smart Generic Fallback for ALL other RME tables (Pengkajian Awal, Transfer, Edukasi, Gizi, ICU, Operasi, Skrining, dll.)
  if (!SAFE_TABLE_RE.test(cleanKey) || !validTables.has(cleanKey)) {
    return {
      noRawat: cleanNoRawat,
      previewKey: cleanKey,
      title: toTitleCaseIndonesian(cleanKey.replace(/_/g, ' ')),
      recordCount: 0,
      sections: [],
    };
  }

  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT * FROM \`${cleanKey}\` WHERE no_rawat = ? LIMIT 20`,
    [cleanNoRawat]
  );

  const specMatch =
    RANAP_SUPPORTING_CATALOG.find((c) => c.key === cleanKey || c.tables.includes(cleanKey)) ??
    RALAN_SUPPORTING_CATALOG.find((c) => c.key === cleanKey || c.tables.includes(cleanKey));

  const title = specMatch?.label || toTitleCaseIndonesian(cleanKey.replace(/_/g, ' '));

  const sections: RmePreviewSection[] = rows.map((row, idx) => {
    const entries = Object.entries(row).filter(([k, v]) => {
      if (k === 'no_rawat') return false;
      const val = normalizeStr(v);
      return val !== '' && val !== '0000-00-00' && val !== '00:00:00';
    });
    return {
      heading:
        rows.length > 1
          ? `${title.toUpperCase()} #${idx + 1}`
          : title.toUpperCase(),
      type: 'kv',
      rows: entries.map(([k, v]) => ({
        label: formatColumnLabel(k),
        value: normalizeStr(v),
      })),
    };
  });

  return {
    noRawat: cleanNoRawat,
    previewKey: cleanKey,
    title,
    recordCount: rows.length,
    sections,
  };
}
