import type { StaticImageData } from 'next/image';
import type { AvatarKey } from './rm-types';
import medicalDeskImg from '@/src/assets/images/medical_records_desk_1796250040183.jpg';
import avatarSitiHindun from '@/src/assets/images/siti_hindun_profile.jpg';
import sitiHindunCleanPadded from '@/src/assets/images/siti_hindun_clean_padded_v3.png';
import sitiHindunOutline from '@/src/assets/images/siti_hindun_sticker_v3.png';
import avatarDoctorHendra from '@/src/assets/images/avatar_doctor_hendra_1796250041591.jpg';
import avatarDoctorNadia from '@/src/assets/images/avatar_doctor_nadia_1796250042684.jpg';
import avatarDoctorBudi from '@/src/assets/images/avatar_doctor_budi_1796250042975.jpg';

export const MEDICAL_DESK_IMAGE: StaticImageData = medicalDeskImg;
export const SITI_HINDUN_POPOUT_IMAGE: StaticImageData = sitiHindunCleanPadded;
export const SITI_HINDUN_OUTLINE_IMAGE: StaticImageData = sitiHindunOutline;

export const AVATAR_IMAGES: Record<AvatarKey, StaticImageData> = {
  staff_rina: avatarSitiHindun,
  doctor_hendra: avatarDoctorHendra,
  doctor_nadia: avatarDoctorNadia,
  doctor_budi: avatarDoctorBudi,
};
