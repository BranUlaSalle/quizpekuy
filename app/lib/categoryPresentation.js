export const categoryPresentation = [
  { id: "cultura_peruana", name: "Cultura peruana", description: "Historia, tradiciones y gastronomía" },
  { id: "doble_sentido", name: "Doble sentido", description: "Humor pícaro y preguntas con truco" },
  { id: "cotidiano", name: "Cotidiano", description: "Sentido común y vida diaria" },
  { id: "animales", name: "Animales", description: "Fauna, récords y curiosidades" },
];

export function getCategoryPresentation(id) {
  return categoryPresentation.find((category) => category.id === id);
}
