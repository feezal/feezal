/**
 * feezal-theme-hud — a dark control room: near-black blue, one cyan accent, status colours that
 * only show up when something is wrong. Made for the hud-* elements, works with every family.
 */
import {FONT_FACES} from './fonts.js';

const styleElement = document.createElement('style');

styleElement.textContent = `${FONT_FACES}
.feezal-theme-hud {
    --primary-background-color: #04080f;
    --secondary-background-color: #08111d;
    --card-background-color: rgba(8, 18, 31, 0.88);
    --primary-text-color: #e8f4fb;
    --secondary-text-color: #93aec0;
    --disabled-text-color: #5d7588;
    --divider-color: #1a3850;
    --primary-color: #4cc9f0;
    --accent-color: #e76624;
    --error-color: #ff4d5e;
    --warning-color: #f0b429;
    --success-color: #25c26e;
    --info-color: #2f9fe0;

    --feezal-hud-font-display: 'Chakra Petch', 'Barlow Semi Condensed', sans-serif;
    --feezal-hud-series-1: #2f9fe0;
    --feezal-hud-series-2: #e76624;

    font-family: 'Barlow Semi Condensed', 'Segoe UI', sans-serif;
    font-weight: 500;
}`;

document.head.appendChild(styleElement);
