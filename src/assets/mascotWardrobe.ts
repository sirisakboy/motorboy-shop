import look01 from './images/mascot/wardrobe/01-shorts-daywear.webp';
import look02 from './images/mascot/wardrobe/02-long-sleeve-pro.webp';
import look03 from './images/mascot/wardrobe/03-removable-ink-sleeve.webp';
import look04 from './images/mascot/wardrobe/04-tank-top-summer.webp';
import look05 from './images/mascot/wardrobe/05-afterparty.webp';
import look06 from './images/mascot/wardrobe/06-jigo-urban-biker.webp';
import look07 from './images/mascot/wardrobe/07-track-racer.webp';
import look08 from './images/mascot/wardrobe/08-thai-traditional.webp';
import look09 from './images/mascot/wardrobe/09-festival-important-day.webp';
import look10 from './images/mascot/wardrobe/10-mourning.webp';
import type { MascotWardrobeId } from '../services/mascotWardrobe';

/** All wardrobe art is bundled with the app. No remote URL or runtime asset fetch is used. */
export const RCMB_MASCOT_WARDROBE_ASSETS: Record<MascotWardrobeId, string> = {
  '01-shorts-daywear': look01,
  '02-long-sleeve-pro': look02,
  '03-removable-ink-sleeve': look03,
  '04-tank-top-summer': look04,
  '05-afterparty': look05,
  '06-jigo-urban-biker': look06,
  '07-track-racer': look07,
  '08-thai-traditional': look08,
  '09-festival-important-day': look09,
  '10-mourning': look10,
};
