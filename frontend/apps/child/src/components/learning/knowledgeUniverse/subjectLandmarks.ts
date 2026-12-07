/** Explicit subject art configuration; unknown subjects get a generic seed. */
export interface SubjectLandmark {
  landmark: string
  accent: string
  terrain: string
}

const LANDMARKS: Record<string, SubjectLandmark> = {
  chinese: { landmark: 'book-tree', accent: '#e59a86', terrain: 'forest' },
  mathematics: { landmark: 'geometry', accent: '#79b7d6', terrain: 'lake' },
  math: { landmark: 'geometry', accent: '#79b7d6', terrain: 'lake' },
  english: { landmark: 'letter-house', accent: '#b9a6db', terrain: 'cream' },
  ethics_law: { landmark: 'balance', accent: '#f6e3b4', terrain: 'cream' },
  politics: { landmark: 'balance', accent: '#f6e3b4', terrain: 'cream' },
  art: { landmark: 'palette', accent: '#e59a86', terrain: 'coral' },
  pe_health: { landmark: 'track', accent: '#8fd6b4', terrain: 'mint' },
  physical_education: { landmark: 'track', accent: '#8fd6b4', terrain: 'mint' },
  personal_social: { landmark: 'house', accent: '#f6e3b4', terrain: 'cream' },
  information_technology: { landmark: 'robot', accent: '#79b7d6', terrain: 'lake' },
  computing: { landmark: 'robot', accent: '#79b7d6', terrain: 'lake' },
}

export function landmarkFor(subject: string): SubjectLandmark {
  return LANDMARKS[subject] ?? { landmark: 'seed', accent: '#b9a6db', terrain: 'lavender' }
}
