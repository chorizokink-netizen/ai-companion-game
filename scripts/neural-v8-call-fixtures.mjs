export const neuralV8CallCases = [
  ['mira-1','female','Яка буде вечеря?','rich-mira-food-01'],
  ['mira-2','female','Нарешті вдалося!','rich-mira-joy-01'],
  ['mira-3','female','Нарешті вдалося!','rich-mira-joy-01'],
  ['marko-1','male','Розкажи жарт','rich-marko-joke-01'],
  ['marko-2','male','Розкажи жарт','rich-marko-joke-01'],
  ['marko-3','male','Розкажи жарт','rich-marko-joke-01'],
];

export function missingNeuralV8CallClips(face, phrases) {
  const fixture = neuralV8CallCases.find(([id]) => id === face);
  if (!fixture) throw new RangeError('Unexpected Neural V8 portrait: '+face);
  const keys = new Set(Array.isArray(phrases) ? phrases.map(p => p?.id) : []);
  return ['intro-day','intro-night',fixture[3]].filter(id => !keys.has(id));
}
