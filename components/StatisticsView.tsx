'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import { Award, CheckCircle2, Info } from 'lucide-react';
import type {
  DailyCensusEntry,
  DoctorMaster,
  MedicalRecordFile,
  WardMaster,
} from '@/lib/rm-types';
import {
  aggregateDoctorQuality,
  aggregateTopDiagnoses,
  calculateHospitalIndicators,
  evaluateBarberJohnsonEfficiency,
} from '@/lib/rm-calculations';
import { AVATAR_IMAGES } from '@/lib/rm-assets';

interface StatisticsViewProps {
  records: MedicalRecordFile[];
  census: DailyCensusEntry[];
  wards: WardMaster[];
  doctors: DoctorMaster[];
}

export default function StatisticsView({
  records,
  census,
  wards,
  doctors,
}: StatisticsViewProps) {
  const [selectedWardId, setSelectedWardId] = useState<string>('all');

  const overallIndicators = useMemo(
    () => calculateHospitalIndicators(census, wards, 'all'),
    [census, wards]
  );

  const activeIndicators = useMemo(
    () => calculateHospitalIndicators(census, wards, selectedWardId),
    [census, wards, selectedWardId]
  );

  const evaluation = useMemo(
    () =>
      evaluateBarberJohnsonEfficiency({
        bor: activeIndicators.bor,
        avlos: activeIndicators.avlos,
        toi: activeIndicators.toi,
        btoAnnual: activeIndicators.btoAnnual,
      }),
    [activeIndicators]
  );

  const wardPoints = useMemo(() => {
    return wards.map((w) => {
      const ind = calculateHospitalIndicators(census, wards, w.id);
      return { ward: w, indicators: ind };
    });
  }, [census, wards]);

  const topDiagnoses = useMemo(() => aggregateTopDiagnoses(records, 10), [records]);
  const doctorQuality = useMemo(
    () => aggregateDoctorQuality(records, doctors),
    [records, doctors]
  );
  const doctorAvatarMap = useMemo(
    () => new Map(doctors.map((d) => [d.id, d.avatarKey])),
    [doctors]
  );

  // Barber-Johnson Chart coordinate mapping:
  // X-axis: TOI from 0 to 6 days -> pixel x in [58, 520]
  // Y-axis: AvLOS from 0 to 12 days -> pixel y in [300, 32]
  const mapX = (toi: number) => 58 + (Math.min(6, Math.max(0, toi)) / 6) * 462;
  const mapY = (avlos: number) => 300 - (Math.min(12, Math.max(0, avlos)) / 12) * 268;

  // BOR ray slope: AvLOS / (AvLOS + TOI) = BOR => AvLOS = (BOR / (1 - BOR)) * TOI
  function borRayEnd(borRatio: number): { x: number; y: number } {
    const slope = borRatio / (1 - borRatio);
    // Intersect either x=6 or y=12
    const yAtMaxX = slope * 6;
    if (yAtMaxX <= 12) {
      return { x: mapX(6), y: mapY(yAtMaxX) };
    }
    const xAtMaxY = 12 / slope;
    return { x: mapX(xAtMaxY), y: mapY(12) };
  }

  // Ideal Barber-Johnson Region (Depkes RI: TOI 1..3, AvLOS 6..9, BOR 60%..85%)
  // Polygon vertices in (TOI, AvLOS):
  // Lower bound BOR 60% -> slope 1.5 (at TOI=3, AvLOS=4.5; clamped by AvLOS>=6 => TOI 1..3, AvLOS 6..9 intersected with BOR 60..85%)
  const idealPolygonPoints = [
    [1, 6],
    [3, 6],
    [3, 9],
    [1.59, 9], // 85% BOR at AvLOS=9 -> TOI = 9*(0.15/0.85) = 1.59
    [1.06, 6], // 85% BOR at AvLOS=6 -> TOI = 6*(0.15/0.85) = 1.06
  ]
    .map(([t, l]) => `${mapX(t).toFixed(1)},${mapY(l).toFixed(1)}`)
    .join(' ');

  const maxDiagCount = Math.max(1, ...topDiagnoses.map((d) => d.count));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] text-balance">
            Statistik RS &amp; Grafik Barber-Johnson
          </h1>
          <p className="mt-1 text-sm text-[#6E738E]">
            Evaluasi efisiensi pengelolaan tempat tidur standar Depkes RI, 10 besar penyakit ICD-10, dan mutu kelengkapan per DPJP.
          </p>
        </div>

        <select
          aria-label="Pilih fokus bangsal pada Grafik Barber-Johnson"
          value={selectedWardId}
          onChange={(e) => setSelectedWardId(e.target.value)}
          className="no-print rounded-full border border-[#E6E8F2] bg-[#F8F9FD] px-4 py-2.5 text-xs font-semibold text-[#2E324B] focus:border-[#5B50F0] focus:bg-white focus:outline-none"
        >
          <option value="all">Semua Bangsal (Keseluruhan RS)</option>
          {wards.map((w) => (
            <option key={w.id} value={w.id}>
              {w.nama} ({w.jumlahTT} TT)
            </option>
          ))}
        </select>
      </div>

      {/* Main Barber-Johnson Workbench (Dark Midnight Card matching reference aesthetic) */}
      <section className="rounded-[28px] bg-[#181B2C] p-5 sm:p-6 text-white">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* SVG Coordinate Chart */}
          <div className="lg:col-span-8 rounded-[22px] bg-[#20243A] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Grafik Barber-Johnson (TOI vs AvLOS)
                </h2>
                <p className="text-[11px] text-[#9BA0BC]">
                  Area arsiran ungu menandakan Daerah Efisiensi Ideal Depkes RI (BOR 60–85%, AvLOS 6–9 hr, TOI 1–3 hr)
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-[#A8A1FF] tabular-nums">
                Titik Aktif: TOI {activeIndicators.toi} · AvLOS {activeIndicators.avlos}
              </span>
            </div>

            <svg
              viewBox="0 0 560 340"
              className="w-full h-auto"
              role="img"
              aria-label={`Grafik Barber-Johnson menampilkan posisi TOI ${activeIndicators.toi} hari dan AvLOS ${activeIndicators.avlos} hari dengan BOR ${activeIndicators.bor}%`}
            >
              {/* Grid lines */}
              {[0, 1, 2, 3, 4, 5, 6].map((t) => (
                <g key={`gx-${t}`}>
                  <line
                    x1={mapX(t)}
                    y1={32}
                    x2={mapX(t)}
                    y2={300}
                    stroke="#313756"
                    strokeWidth="1"
                    strokeDasharray={t === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={mapX(t)}
                    y={318}
                    textAnchor="middle"
                    fill="#9BA0BC"
                    fontSize="11"
                  >
                    {t}
                  </text>
                </g>
              ))}
              {[0, 3, 6, 9, 12].map((l) => (
                <g key={`gy-${l}`}>
                  <line
                    x1={58}
                    y1={mapY(l)}
                    x2={520}
                    y2={mapY(l)}
                    stroke="#313756"
                    strokeWidth="1"
                    strokeDasharray={l === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={46}
                    y={mapY(l) + 4}
                    textAnchor="end"
                    fill="#9BA0BC"
                    fontSize="11"
                  >
                    {l}
                  </text>
                </g>
              ))}

              {/* BOR reference diagonal rays (60%, 75%, 85%) */}
              {[
                { label: 'BOR 60%', ratio: 0.6, color: '#6E7599' },
                { label: 'BOR 75%', ratio: 0.75, color: '#8A84F8' },
                { label: 'BOR 85%', ratio: 0.85, color: '#6E7599' },
              ].map((ray) => {
                const end = borRayEnd(ray.ratio);
                return (
                  <g key={ray.label}>
                    <line
                      x1={mapX(0)}
                      y1={mapY(0)}
                      x2={end.x}
                      y2={end.y}
                      stroke={ray.color}
                      strokeWidth="1.2"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={end.x - 4}
                      y={Math.max(24, end.y - 6)}
                      textAnchor="end"
                      fill="#B4B9D4"
                      fontSize="10"
                    >
                      {ray.label}
                    </text>
                  </g>
                );
              })}

              {/* Ideal Efficiency Region Polygon */}
              <polygon
                points={idealPolygonPoints}
                fill="#5B50F0"
                fillOpacity="0.28"
                stroke="#8E86FF"
                strokeWidth="2"
              />
              <text
                x={mapX(2.15)}
                y={mapY(7.4)}
                textAnchor="middle"
                fill="#E0DEFF"
                fontSize="10"
                fontWeight="600"
              >
                DAERAH IDEAL
              </text>

              {/* Individual ward dots */}
              {wardPoints.map(({ ward, indicators }) => {
                const cx = mapX(indicators.toi);
                const cy = mapY(indicators.avlos);
                const isActive = selectedWardId === ward.id;
                return (
                  <g
                    key={ward.id}
                    onClick={() => setSelectedWardId(ward.id)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isActive ? 7 : 4.5}
                      fill={isActive ? '#FFFFFF' : '#9E97FF'}
                      stroke="#5B50F0"
                      strokeWidth={isActive ? 3 : 1.5}
                    />
                  </g>
                );
              })}

              {/* Active / Hospital overall highlighted point */}
              <circle
                cx={mapX(activeIndicators.toi)}
                cy={mapY(activeIndicators.avlos)}
                r={12}
                fill="#5B50F0"
                fillOpacity="0.35"
              />
              <circle
                cx={mapX(activeIndicators.toi)}
                cy={mapY(activeIndicators.avlos)}
                r={6}
                fill="#FFFFFF"
                stroke="#5B50F0"
                strokeWidth="3"
              />

              {/* Axis labels */}
              <text
                x={290}
                y={336}
                textAnchor="middle"
                fill="#D4D8EE"
                fontSize="11"
                fontWeight="600"
              >
                TOI — Turn Over Interval (hari)
              </text>
              <text
                x={16}
                y={168}
                textAnchor="middle"
                fill="#D4D8EE"
                fontSize="11"
                fontWeight="600"
                transform="rotate(-90 16 168)"
              >
                AvLOS — Lama Rawat (hari)
              </text>
            </svg>
          </div>

          {/* Right Indigo Interpretation Card */}
          <div className="lg:col-span-4 rounded-[22px] bg-gradient-to-br from-[#645CD9] to-[#4D45B5] p-5 flex flex-col justify-between h-full">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-white/80">
                <Info className="h-4 w-4" aria-hidden="true" />
                <span>Interpretasi Efisiensi</span>
              </div>
              <h3 className="mt-2 text-xl font-bold text-white">
                {selectedWardId === 'all'
                  ? 'Keseluruhan Rumah Sakit'
                  : wards.find((w) => w.id === selectedWardId)?.nama ?? 'Bangsal'}
              </h3>
              <p className="mt-1.5 text-xs text-white/85 leading-relaxed">
                {evaluation.summaryText}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2.5 tabular-nums">
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[11px] text-white/75">BOR</p>
                  <p className="text-lg font-bold text-white">
                    {activeIndicators.bor}%
                  </p>
                  <p className="text-[10px] text-white/80">
                    {evaluation.borIdeal ? 'Ideal' : 'Di luar 60–85%'}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[11px] text-white/75">AvLOS</p>
                  <p className="text-lg font-bold text-white">
                    {activeIndicators.avlos} hr
                  </p>
                  <p className="text-[10px] text-white/80">
                    {evaluation.avlosIdeal ? 'Ideal' : 'Di luar 6–9 hr'}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[11px] text-white/75">TOI</p>
                  <p className="text-lg font-bold text-white">
                    {activeIndicators.toi} hr
                  </p>
                  <p className="text-[10px] text-white/80">
                    {evaluation.toiIdeal ? 'Ideal' : 'Di luar 1–3 hr'}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[11px] text-white/75">BTO / Thn</p>
                  <p className="text-lg font-bold text-white">
                    {activeIndicators.btoAnnual}×
                  </p>
                  <p className="text-[10px] text-white/80">
                    {evaluation.btoIdeal ? 'Ideal' : 'Target 40–50×'}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-white/15 flex items-center justify-between text-xs">
              <span className="text-white/80">
                RS Total BOR: <strong className="font-mono">{overallIndicators.bor}%</strong>
              </span>
              {selectedWardId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedWardId('all')}
                  className="rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#181B2C]"
                >
                  Lihat Semua RS
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column Analytics: Top 10 ICD-10 Diagnoses & DPJP Completeness */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Top 10 Diagnoses ICD-10 */}
        <section className="lg:col-span-7 rounded-[26px] border border-[#ECEEF6] bg-white p-5 sm:p-6">
          <div className="pb-4 border-b border-[#F0F1F7]">
            <h2 className="text-base font-bold text-[#171928]">
              10 Besar Penyakit Rawat Inap (ICD-10)
            </h2>
            <p className="text-xs text-[#6E738E]">
              Teragregasi otomatis dari berkas assembling yang masuk pada periode berjalan.
            </p>
          </div>

          <div className="mt-4 space-y-3.5">
            {topDiagnoses.map((item, idx) => {
              const widthPct = Math.max(12, Math.round((item.count / maxDiagCount) * 100));
              return (
                <div key={item.kode} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-[#5B50F0] w-5 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-mono font-bold text-[#171928] shrink-0">
                        {item.kode}
                      </span>
                      <span className="text-[#4B506B] truncate">{item.nama}</span>
                    </div>
                    <span className="font-mono font-semibold text-[#171928] tabular-nums shrink-0">
                      {item.count} kasus ({item.percentage}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#F1F2FA] overflow-hidden">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-[#5B50F0] to-[#8780FF]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* DPJP Completeness Breakdown */}
        <section className="lg:col-span-5 rounded-[26px] border border-[#ECEEF6] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#F0F1F7]">
            <div>
              <h2 className="text-base font-bold text-[#171928]">
                Kelengkapan Berkas per DPJP
              </h2>
              <p className="text-xs text-[#6E738E]">
                Evaluasi ketepatan pengisian catatan medis dokter penanggung jawab.
              </p>
            </div>
            <Award className="h-5 w-5 text-[#5B50F0]" aria-hidden="true" />
          </div>

          <div className="mt-4 space-y-3">
            {doctorQuality.map((doc) => {
              const avatarKey = doctorAvatarMap.get(doc.dpjpId);
              return (
                <div
                  key={doc.dpjpId}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#F0F1F8] bg-[#FAFBFD] p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative h-10 w-10 overflow-hidden rounded-full bg-[#ECEEF6] shrink-0">
                      {avatarKey && (
                        <Image
                          src={AVATAR_IMAGES[avatarKey]}
                          alt={doc.namaDokter}
                          fill
                          sizes="40px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#171928] truncate">
                        {doc.namaDokter}
                      </p>
                      <p className="text-[11px] text-[#6E738E] truncate">
                        {doc.spesialisasi} · {doc.totalBerkas} berkas
                      </p>
                    </div>
                  </div>

                  <div className="text-right tabular-nums shrink-0">
                    <p className="text-sm font-bold text-[#171928] flex items-center justify-end gap-1">
                      {doc.completenessRate >= 80 && (
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-[#16A34A]"
                          aria-hidden="true"
                        />
                      )}
                      <span>{doc.completenessRate}%</span>
                    </p>
                    <p className="text-[11px] text-[#6E738E]">
                      {doc.belumLengkapCount} KLPCM
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
