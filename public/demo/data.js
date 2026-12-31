// Safe, public sample content for the offline browser demo.

export const DEMO_NAMES = { a: 'Player A', b: 'Bot B' };

export const DEMO_KNOWME = [
  {
    id: 'demo-km-1',
    tier: 1,
    type: 'choice',
    prompt: 'Pick one for a late-night snack',
    options: ['Instant noodles', 'Cold pizza', 'Ice cream', 'Toast & jam'],
  },
  {
    id: 'demo-km-2',
    tier: 1,
    type: 'number',
    prompt: 'How many unread tabs are open on your phone right now?',
    min: 0,
    max: 50,
    tolerance: 5,
  },
  {
    id: 'demo-km-3',
    tier: 2,
    type: 'choice',
    prompt: 'Ideal Sunday plan with zero obligations',
    options: ['Sleep till noon', 'Movie marathon', 'Long walk outside', 'Deep-dive a hobby'],
  },
  {
    id: 'demo-km-4',
    tier: 2,
    type: 'number',
    prompt: 'How many hours of sleep do you actually need to feel human?',
    min: 4,
    max: 11,
    tolerance: 1,
  },
];

export const DEMO_TRIVIA = [
  {
    id: 'demo-tv-1',
    category: 'Science',
    q: 'Which planet in our solar system rotates on its side at roughly 98 degrees?',
    options: ['Uranus', 'Neptune', 'Venus', 'Mercury'],
    answer: 0,
  },
  {
    id: 'demo-tv-2',
    category: 'World',
    q: 'Which country has the most natural lakes in the world?',
    options: ['Canada', 'Finland', 'Russia', 'Sweden'],
    answer: 0,
  },
  {
    id: 'demo-tv-3',
    category: 'Tech',
    q: 'What HTTP status code means "Too Many Requests"?',
    options: ['429', '418', '422', '503'],
    answer: 0,
  },
  {
    id: 'demo-tv-4',
    category: 'Movies',
    q: 'Which animated studio released Spirited Away in 2001?',
    options: ['Studio Ghibli', 'Pixar', 'DreamWorks', 'Kyoto Animation'],
    answer: 0,
  },
  {
    id: 'demo-tv-5',
    category: 'Sports',
    q: 'How many players from one team are on the court in a standard basketball game?',
    options: ['5', '6', '7', '4'],
    answer: 0,
  },
  {
    id: 'demo-tv-6',
    category: 'Music',
    q: 'How many keys are on a standard full-size piano?',
    options: ['88', '76', '92', '84'],
    answer: 0,
  },
];
