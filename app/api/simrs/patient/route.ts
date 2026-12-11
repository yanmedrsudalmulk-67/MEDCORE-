import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { getLocalTodayIso } from '@/lib/rm-calculations';
import { readStoreFromFile } from '@/lib/rm-file-store';
import { RSUD_DOCTORS_MASTER } from '@/lib/rm-seed';
import { getCensusSheetLabel, type KlpcmServiceType } from '@/lib/rm-types';
import { readSimrsSession } from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import {
  computePatientAgeYears,
  isValidSqlDate,
  mapSimrsBangsalToSheetId,
  mapSimrsPoliToKlpcmUnit,
  resolveSimrsDoctorForKlpcm,
} from '@/lib/simrs-mapping';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RawPatientRow extends RowDataPacket {
  no_rkm_medis: string;
  nm_pasien: string;
  jk: 'L' | 'P' | null;
  tgl_lahir: string | null;
  umur: string | null;
}

interface RawLastRegRow extends RowDataPacket {
  no_rawat: string;
  tgl_registrasi: string | null;
  umurdaftar: number | null;
  sttsumur: string | null;
  status_lanjut: string | null;
  kd_poli: string | null;
  nm_poli: string | null;
  kd_dokter: string | null;
  nm_dokter: string | null;
}

interface RawLastKamarRow extends RowDataPacket {
  tgl_masuk: string | null;
  tgl_keluar: string | null;
  diagnosa_awal: string | null;
  diagnosa_akhir: string | null;
  kd_bangsal: string | null;
  nm_bangsal: string | null;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawQuery = (searchParams.get('noRM') ?? '').trim();
    const cleaned = rawQuery.replace(/^RM-/i, '').trim();

    if (cleaned.length < 3) {
      return NextResponse.json({
        ok: true,
        found: false,
        offline: false,
      });
    }

    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);
    if (!ping.connected) {
      return NextResponse.json({
        ok: true,
        offline: true,
        found: false,
      });
    }

    const storeResult = await readStoreFromFile().catch(() => null);
    const doctors = storeResult?.state.doctors ?? RSUD_DOCTORS_MASTER;

    const { result } = await withSimrsConnection(
      session.mode,
      session.customXmlPath,
      async (conn) => {
        const [patientRows] = await conn.query<RawPatientRow[]>(
          `SELECT no_rkm_medis, nm_pasien, jk, tgl_lahir, umur
           FROM pasien
           WHERE no_rkm_medis = ? OR no_rkm_medis LIKE ?
           ORDER BY CASE WHEN no_rkm_medis = ? THEN 0 ELSE 1 END, LENGTH(no_rkm_medis) ASC
           LIMIT 1`,
          [cleaned, `%${cleaned}`, cleaned]
        );

        const patient = patientRows[0];
        if (!patient) {
          return { found: false as const };
        }

        const todayIso = getLocalTodayIso();
        let layanan: KlpcmServiceType = 'rajal';
        let ruangId = '';
        let unitNama = '';
        let dpjpId = doctors[0]?.id ?? '';
        let namaDokter = doctors[0]?.nama ?? '';
        let tglMasuk = todayIso;
        let tglPulang = todayIso;
        let diagnosaKode = '';
        let diagnosaNama = '';
        let ageYears: number | null = computePatientAgeYears(
          null,
          null,
          patient.tgl_lahir,
          todayIso
        );

        try {
          const [regRows] = await conn.query<RawLastRegRow[]>(
            `SELECT
               rp.no_rawat,
               rp.tgl_registrasi,
               rp.umurdaftar,
               rp.sttsumur,
               rp.status_lanjut,
               rp.kd_poli,
               po.nm_poli,
               rp.kd_dokter,
               d.nm_dokter
             FROM reg_periksa rp
             LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
             LEFT JOIN dokter d ON d.kd_dokter = rp.kd_dokter
             WHERE rp.no_rkm_medis = ? AND rp.stts != 'Batal'
             ORDER BY rp.tgl_registrasi DESC, rp.jam_reg DESC
             LIMIT 1`,
            [patient.no_rkm_medis]
          );

          const reg = regRows[0];
          if (reg) {
            const regDate = isValidSqlDate(reg.tgl_registrasi)
              ? String(reg.tgl_registrasi).slice(0, 10)
              : todayIso;
            tglMasuk = regDate;
            tglPulang = regDate;

            const computedRegAge = computePatientAgeYears(
              reg.umurdaftar,
              reg.sttsumur,
              patient.tgl_lahir,
              regDate
            );
            if (computedRegAge !== null) {
              ageYears = computedRegAge;
            }

            const resolvedDoc = resolveSimrsDoctorForKlpcm(
              reg.kd_dokter ?? '',
              reg.nm_dokter ?? '',
              doctors
            );
            dpjpId = resolvedDoc.dpjpId;
            namaDokter = resolvedDoc.namaDokter;

            if (reg.status_lanjut === 'Ranap') {
              layanan = 'ranap';
              const [kamarRows] = await conn.query<RawLastKamarRow[]>(
                `SELECT
                   ki.tgl_masuk,
                   ki.tgl_keluar,
                   ki.diagnosa_awal,
                   ki.diagnosa_akhir,
                   k.kd_bangsal,
                   b.nm_bangsal
                 FROM kamar_inap ki
                 JOIN kamar k ON k.kd_kamar = ki.kd_kamar
                 JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
                 WHERE ki.no_rawat = ?
                 ORDER BY ki.tgl_masuk DESC, ki.jam_masuk DESC
                 LIMIT 1`,
                [reg.no_rawat]
              );
              const ki = kamarRows[0];
              if (ki) {
                if (isValidSqlDate(ki.tgl_masuk)) {
                  tglMasuk = String(ki.tgl_masuk).slice(0, 10);
                }
                if (isValidSqlDate(ki.tgl_keluar)) {
                  tglPulang = String(ki.tgl_keluar).slice(0, 10);
                }
                const sheetId = mapSimrsBangsalToSheetId(
                  ki.kd_bangsal ?? '',
                  ki.nm_bangsal ?? '',
                  ageYears
                );
                if (sheetId) {
                  ruangId = sheetId;
                  unitNama = getCensusSheetLabel(sheetId);
                }
                const fallbackDiag =
                  (ki.diagnosa_akhir && ki.diagnosa_akhir !== '-'
                    ? ki.diagnosa_akhir
                    : ki.diagnosa_awal) ?? '';
                if (fallbackDiag && fallbackDiag !== '-') {
                  diagnosaNama = fallbackDiag.trim();
                }
              }

              try {
                const [dpjpRows] = await conn.query<RowDataPacket[]>(
                  `SELECT dr.kd_dokter, d.nm_dokter
                   FROM dpjp_ranap dr
                   LEFT JOIN dokter d ON d.kd_dokter = dr.kd_dokter
                   WHERE dr.no_rawat = ?
                   LIMIT 1`,
                  [reg.no_rawat]
                );
                const dpjp = dpjpRows[0];
                if (dpjp) {
                  const ranapDoc = resolveSimrsDoctorForKlpcm(
                    String(dpjp.kd_dokter ?? ''),
                    String(dpjp.nm_dokter ?? ''),
                    doctors
                  );
                  dpjpId = ranapDoc.dpjpId;
                  namaDokter = ranapDoc.namaDokter;
                }
              } catch {
                // Ignore optional dpjp_ranap error
              }
            } else {
              const unit = mapSimrsPoliToKlpcmUnit(
                reg.kd_poli ?? '',
                reg.nm_poli ?? ''
              );
              if (unit) {
                layanan = unit.layanan;
                ruangId = unit.ruangId;
                unitNama = unit.unitNama;
              }
            }

            try {
              const [diagRows] = await conn.query<RowDataPacket[]>(
                `SELECT dp.kd_penyakit, pen.nm_penyakit
                 FROM diagnosa_pasien dp
                 LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
                 WHERE dp.no_rawat = ?
                 ORDER BY dp.prioritas ASC
                 LIMIT 1`,
                [reg.no_rawat]
              );
              const dg = diagRows[0];
              if (dg) {
                diagnosaKode = String(dg.kd_penyakit ?? '').trim();
                const nm = String(dg.nm_penyakit ?? '').trim();
                if (nm) diagnosaNama = nm;
              }
            } catch {
              // Ignore optional diagnosa_pasien error
            }
          }
        } catch {
          // Return basic demographic info if last visit lookup fails
        }

        return {
          found: true as const,
          patient: {
            noRM: patient.no_rkm_medis.trim(),
            namaPasien: patient.nm_pasien.trim(),
            usia: ageYears ?? 0,
            jenisKelamin: patient.jk === 'P' ? ('P' as const) : ('L' as const),
            layanan,
            ruangId,
            unitNama,
            dpjpId,
            namaDokter,
            tglMasuk,
            tglPulang,
            diagnosaKode,
            diagnosaNama,
          },
        };
      }
    );

    return NextResponse.json({
      ok: true,
      offline: false,
      ...result,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      offline: false,
      found: false,
    });
  }
}
