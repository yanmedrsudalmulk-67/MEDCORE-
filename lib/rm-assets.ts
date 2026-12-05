import type { StaticImageData } from 'next/image';
import type { AvatarKey } from './rm-types';
import medicalDeskImg from '@/src/assets/images/medical_records_desk_1796250040183.jpg';
import sitiHindunCleanPadded from '@/src/assets/images/siti_hindun_clean_padded_v3.png';
import sitiHindunOutline from '@/src/assets/images/siti_hindun_sticker_v3.png';
import avatarDoctorHendra from '@/src/assets/images/avatar_doctor_hendra_gray.jpg';
import avatarDoctorNadia from '@/src/assets/images/avatar_doctor_nadia_gray.jpg';
import avatarDoctorBudi from '@/src/assets/images/avatar_doctor_budi_gray.jpg';
import avatarDoctorHijrah from '@/src/assets/images/avatar_doctor_hijrah_gray.jpg';
import avatarDoctorNiko from '@/src/assets/images/avatar_doctor_niko_gray.jpg';
import avatarDoctorDhyniek from '@/src/assets/images/avatar_doctor_dhyniek_gray.jpg';
import avatarDoctorFerry from '@/src/assets/images/avatar_doctor_ferry_gray.jpg';
import avatarDoctorHaris from '@/src/assets/images/avatar_doctor_haris_gray.jpg';
import avatarDoctorBilly from '@/src/assets/images/avatar_doctor_billy_gray.jpg';
import avatarDoctorMuthiah from '@/src/assets/images/avatar_doctor_muthiah_gray.jpg';
import kpiIconKlpcmBlue from '@/src/assets/images/kpi_icon_klpcm_blue_transparent.png';
import kpiIconTimelinessGold from '@/src/assets/images/kpi_icon_timeliness_gold_transparent.png';
import kpiIconBorEmerald from '@/src/assets/images/kpi_icon_bor_emerald_transparent.png';
import kpiIconBarberCrimson from '@/src/assets/images/kpi_icon_barber_crimson_transparent.png';

export const MEDICAL_DESK_IMAGE: StaticImageData = medicalDeskImg;
export const SITI_HINDUN_POPOUT_IMAGE: StaticImageData = sitiHindunCleanPadded;
export const SITI_HINDUN_OUTLINE_IMAGE: StaticImageData = sitiHindunOutline;

export const KPI_3D_ICONS = {
  klpcm: kpiIconKlpcmBlue,
  timeliness: kpiIconTimelinessGold,
  bor: kpiIconBorEmerald,
  barber: kpiIconBarberCrimson,
} as const;

export const AVATAR_IMAGES: Record<AvatarKey, StaticImageData | string> = {
  staff_rina: sitiHindunCleanPadded,
  doctor_hendra: avatarDoctorHendra,
  doctor_nadia: avatarDoctorNadia,
  doctor_budi: avatarDoctorBudi,
  doctor_hijrah: avatarDoctorHijrah,
  doctor_niko: avatarDoctorNiko,
  doctor_dhyniek: avatarDoctorDhyniek,
  doctor_ferry: avatarDoctorFerry,
  doctor_haris: avatarDoctorHaris,
  doctor_billy: avatarDoctorBilly,
  doctor_muthiah: avatarDoctorMuthiah,
};
