import { NextResponse } from 'next/server';
import type { KlpcmServiceType, RmePatientDetailPayload } from '@/lib/rm-types';
import { findPatientInSimrsRmeCache } from '@/lib/simrs-cache';
import { readSimrsSession } from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { fetchRmePatientDetailFromSimrs } from '@/lib/simrs-rme';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const noRawat = (url.searchParams.get('noRawat') || '').trim();
    if (!noRawat) {
      return NextResponse.json(
        { ok: false, error: 'Parameter noRawat wajib diisi.' },
        { status: 400 }
      );
    }

    const rawLayanan = url.searchParams.get('layanan');
    const layanan: KlpcmServiceType | undefined =
      rawLayanan === 'ranap' || rawLayanan === 'rajal' || rawLayanan === 'igd'
        ? rawLayanan
        : undefined;

    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    const serveOfflineCachedDetail = async () => {
      const cached = await findPatientInSimrsRmeCache(noRawat, layanan);
      if (!cached) {
        return NextResponse.json(
          {
            ok: false,
            offline: true,
            error:
              'Koneksi SIMRS sedang offline — detail pasien ini belum tersimpan dalam cache lokal.',
          },
          { status: 503 }
        );
      }
      const r = cached.row;
      const isRanap = r.layanan === 'ranap';
      const detail: RmePatientDetailPayload = {
        noRawat: r.noRawat,
        layanan: r.layanan,
        header: {
          noRawat: r.noRawat,
          noRM: r.noRM,
          namaPasien: r.namaPasien,
          jenisKelaminLabel: r.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki',
          umurText: r.umurText,
          tglMasukLabel: isRanap
            ? `${r.tglMasuk}${r.jamMasuk ? ` ${r.jamMasuk}` : ''}`
            : `${r.tglMasuk}${r.jamMasuk ? ` ${r.jamMasuk}` : ''}`,
          ruangAtauPoliLabel: r.reportingUnitNama || r.nmUnitSimrs,
          kamarKelasLabel: r.kdKamar
            ? `${r.nmUnitSimrs} (${r.kdKamar}${r.kelas ? ` / ${r.kelas}` : ''})`
            : r.nmUnitSimrs,
          statusPulangLabel: r.statusPulang || '-',
          statusPulangTone: r.isComplete ? 'green' : 'blue',
          dpjpUtama: r.dpjp,
          penjamin: r.penjamin,
          kdPj: r.kdPj,
          kategoriLabel:
            r.kategori === 'Semua' ? 'Pasien Rawat Inap' : r.kategori,
        },
        summary: {
          filledCount: r.filledCount,
          totalMandatory: r.totalMandatory,
          missingCount: r.missingCount,
          completenessPct: r.completenessPct,
          isComplete: r.isComplete,
          hasMapping: r.totalMandatory > 0,
        },
        missingMandatory: r.missingDocNames.map((nm, idx) => ({
          id: `offline-missing-${idx}`,
          nmDokumen: nm,
          statusText: 'Belum Diisi',
          isMandatory: true,
          isFilled: false,
          previewKey: '',
          matchedTables: [],
          prioritasText: isRanap ? 'Wajib Sebelum Pasien Pulang' : 'Wajib Diisi',
        })),
        filledMandatory: r.filledDocNames.map((nm, idx) => ({
          id: `offline-filled-${idx}`,
          nmDokumen: nm,
          statusText: 'Terisi (Wajib)',
          isMandatory: true,
          isFilled: true,
          previewKey: '',
          matchedTables: [],
        })),
        supportingDocs: [],
        verificationMessage: `Mode Offline (cache terakhir ${cached.syncedAt}) — status dokumen berasal dari sinkronisasi terakhir SIMRS Khanza. Preview isi dokumen aktif saat terhubung jaringan RSUD.`,
        loadedAt: cached.syncedAt,
        offline: true,
        fromCache: true,
      };
      return NextResponse.json({
        ok: true,
        offline: true,
        fromCache: true,
        data: detail,
      });
    };

    if (!ping.connected) {
      return await serveOfflineCachedDetail();
    }

    try {
      const { result } = await withSimrsConnection(
        session.mode,
        session.customXmlPath,
        (conn) => fetchRmePatientDetailFromSimrs(conn, noRawat, layanan)
      );

      return NextResponse.json({
        ok: true,
        offline: false,
        data: result,
      });
    } catch {
      return await serveOfflineCachedDetail();
    }
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal memuat detail Status Data RME pasien.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
