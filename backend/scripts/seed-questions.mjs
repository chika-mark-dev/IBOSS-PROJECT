const API_URL = process.env.API_URL ?? 'https://iboss-project-1.onrender.com';
const TOKEN = process.env.TOKEN;
const EXAM_ID = process.env.EXAM_ID;

if (!TOKEN || !EXAM_ID) {
  console.error('Set TOKEN (admin access token) and EXAM_ID first.');
  process.exit(1);
}

const questions = [
  {
    text: 'What is the basic structural and functional unit of all living organisms?',
    options: ['Cell', 'Tissue', 'Organ', 'Molecule'],
    correctIndex: 0,
  },
  {
    text: 'Which organelle is known as the powerhouse of the cell?',
    options: ['Nucleus', 'Ribosome', 'Mitochondrion', 'Golgi apparatus'],
    correctIndex: 2,
  },
  {
    text: 'Which green pigment allows plants to absorb light for photosynthesis?',
    options: ['Carotene', 'Chlorophyll', 'Hemoglobin', 'Melanin'],
    correctIndex: 1,
  },
  {
    text: 'What is the process by which plants make their own food using sunlight?',
    options: ['Respiration', 'Digestion', 'Photosynthesis', 'Transpiration'],
    correctIndex: 2,
  },
  {
    text: 'Which molecule carries genetic information in most living organisms?',
    options: ['RNA', 'Protein', 'DNA', 'Lipid'],
    correctIndex: 2,
  },
  {
    text: 'How many chromosomes are in a normal human body cell?',
    options: ['23', '46', '44', '92'],
    correctIndex: 1,
  },
  {
    text: 'Which blood cells are responsible for carrying oxygen around the body?',
    options: [
      'White blood cells',
      'Platelets',
      'Red blood cells',
      'Plasma cells',
    ],
    correctIndex: 2,
  },
  {
    text: 'What is the largest organ of the human body?',
    options: ['Liver', 'Skin', 'Lungs', 'Heart'],
    correctIndex: 1,
  },
  {
    text: 'Which organ produces insulin?',
    options: ['Liver', 'Kidney', 'Pancreas', 'Stomach'],
    correctIndex: 2,
  },
  {
    text: 'Which scientist is known as the father of genetics for his work with pea plants?',
    options: [
      'Charles Darwin',
      'Gregor Mendel',
      'Louis Pasteur',
      'Robert Hooke',
    ],
    correctIndex: 1,
  },
  {
    text: 'Which type of organism is killed by antibiotics?',
    options: ['Viruses', 'Bacteria', 'Fungi', 'Protozoa'],
    correctIndex: 1,
  },
  {
    text: 'To which kingdom do mushrooms belong?',
    options: ['Plantae', 'Animalia', 'Fungi', 'Protista'],
    correctIndex: 2,
  },
  {
    text: 'Which organelle is the site of protein synthesis?',
    options: ['Ribosome', 'Lysosome', 'Mitochondrion', 'Vacuole'],
    correctIndex: 0,
  },
  {
    text: 'How many chambers does the human heart have?',
    options: ['Two', 'Three', 'Four', 'Five'],
    correctIndex: 2,
  },
  {
    text: 'Which type of cell division produces gametes (sex cells)?',
    options: ['Mitosis', 'Meiosis', 'Binary fission', 'Budding'],
    correctIndex: 1,
  },
  {
    text: 'Which organelle contains digestive enzymes to break down waste?',
    options: ['Lysosome', 'Nucleus', 'Chloroplast', 'Ribosome'],
    correctIndex: 0,
  },
  {
    text: 'Which blood vessels carry blood away from the heart?',
    options: ['Veins', 'Capillaries', 'Arteries', 'Venules'],
    correctIndex: 2,
  },
  {
    text: 'What is the study of the relationships between organisms and their environment called?',
    options: ['Genetics', 'Ecology', 'Anatomy', 'Taxonomy'],
    correctIndex: 1,
  },
  {
    text: 'Which mechanism did Charles Darwin propose as the main driver of evolution?',
    options: [
      'Inheritance of acquired traits',
      'Natural selection',
      'Spontaneous generation',
      'Genetic drift',
    ],
    correctIndex: 1,
  },
  {
    text: 'Which vitamin does the human skin produce when exposed to sunlight?',
    options: ['Vitamin A', 'Vitamin B12', 'Vitamin C', 'Vitamin D'],
    correctIndex: 3,
  },
];
for (const [i, question] of questions.entries()) {
  const res = await fetch(`${API_URL}/exams/${EXAM_ID}/questions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify(question),
  });
  console.log(`${i + 1}/10 -> ${res.status}`);
  if (!res.ok) {
    console.error(await res.text());
    process.exit(1);
  }
}
