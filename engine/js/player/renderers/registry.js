import { createGita700Renderer } from './gita-700.js';
import { createGitaYogaRenderer } from './gita-yoga.js';
import { createGitaSaraRenderer } from './gita-sara.js';
import { createVerseChantRenderer } from './verse-chant.js';

const renderers = {
  'player-1': async () => createGita700Renderer(),
  'player-2': async () => createGitaYogaRenderer(),
  'player-3': async (options) => createGitaSaraRenderer(options),
  'player-4': async (options) => createVerseChantRenderer({ textAlignment: options.experience.textAlignment })
};

let experiences = {};

export function makeExperience(entry) {
  const load = renderers[entry.renderer];
  return { ...entry, available: entry.available !== false, supported: Boolean(load), load: load ? (options = {}) => load({ ...options, experience: options.experience || entry }) : null };
}
export function configureExperiences(distribution) {
  experiences = Object.fromEntries(distribution.experiences.map((entry) => [entry.id, makeExperience(entry)]));
  return experiences;
}

export function getExperience(id) {
  return experiences[id] || null;
}

export function availableExperiences() {
  return Object.entries(experiences).filter(([, experience]) => experience.available);
}
