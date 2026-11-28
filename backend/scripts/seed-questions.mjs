const API_URL = process.env.API_URL ?? 'https://iboss-project-1.onrender.com';
const TOKEN = process.env.TOKEN;
const EXAM_ID = process.env.EXAM_ID;

if (!TOKEN || !EXAM_ID) {
  console.error('Set TOKEN (admin access token) and EXAM_ID first.');
  process.exit(1);
}

const questions = [
  {
    text: 'In which year did World War II end?',
    options: ['1945', '1918', '1939', '1950'],
    correctIndex: 0,
  },
  {
    text: 'Who was the first President of the United States?',
    options: [
      'Thomas Jefferson',
      'George Washington',
      'Abraham Lincoln',
      'John Adams',
    ],
    correctIndex: 1,
  },
  {
    text: 'Which ancient civilization built the pyramids of Giza?',
    options: ['Romans', 'Greeks', 'Persians', 'Egyptians'],
    correctIndex: 3,
  },
  {
    text: 'In which year did Nigeria gain independence from Britain?',
    options: ['1957', '1963', '1960', '1966'],
    correctIndex: 2,
  },
  {
    text: 'Who was the first Prime Minister of independent Nigeria?',
    options: [
      'Abubakar Tafawa Balewa',
      'Nnamdi Azikiwe',
      'Obafemi Awolowo',
      'Ahmadu Bello',
    ],
    correctIndex: 0,
  },
  {
    text: 'Which major event began in France in 1789?',
    options: [
      'The Hundred Years War',
      'The French Revolution',
      'The Napoleonic Wars',
      'The Reformation',
    ],
    correctIndex: 1,
  },
  {
    text: 'Who was the first emperor of Rome?',
    options: ['Julius Caesar', 'Nero', 'Constantine', 'Augustus'],
    correctIndex: 3,
  },
  {
    text: 'In which year did the Berlin Wall fall?',
    options: ['1961', '1975', '1989', '1991'],
    correctIndex: 2,
  },
  {
    text: 'Which West African empire was ruled by Mansa Musa?',
    options: [
      'Mali Empire',
      'Songhai Empire',
      'Ghana Empire',
      'Kanem-Bornu Empire',
    ],
    correctIndex: 0,
  },
  {
    text: 'Who led the Soviet Union during World War II?',
    options: [
      'Vladimir Lenin',
      'Joseph Stalin',
      'Nikita Khrushchev',
      'Leon Trotsky',
    ],
    correctIndex: 1,
  },
  {
    text: 'Which war was fought between the Union and the Confederacy?',
    options: [
      'American Revolutionary War',
      'War of 1812',
      'Mexican-American War',
      'American Civil War',
    ],
    correctIndex: 3,
  },
  {
    text: 'Which ship sank in 1912 after hitting an iceberg on its maiden voyage?',
    options: ['Lusitania', 'Titanic', 'Britannic', 'Bismarck'],
    correctIndex: 1,
  },
  {
    text: 'Who was the first person to walk on the Moon?',
    options: ['Buzz Aldrin', 'Yuri Gagarin', 'John Glenn', 'Neil Armstrong'],
    correctIndex: 3,
  },
  {
    text: 'In which year was the Magna Carta sealed in England?',
    options: ['1066', '1215', '1492', '1666'],
    correctIndex: 1,
  },
  {
    text: 'Which explorer reached the Americas in 1492 on a voyage funded by Spain?',
    options: [
      'Christopher Columbus',
      'Vasco da Gama',
      'Ferdinand Magellan',
      'James Cook',
    ],
    correctIndex: 0,
  },
  {
    text: "Who became South Africa's first democratically elected President in 1994?",
    options: [
      'Thabo Mbeki',
      'F. W. de Klerk',
      'Nelson Mandela',
      'Desmond Tutu',
    ],
    correctIndex: 2,
  },
  {
    text: 'Which treaty formally ended World War I with Germany in 1919?',
    options: [
      'Treaty of Paris',
      'Treaty of Westphalia',
      'Treaty of Versailles',
      'Treaty of Tordesillas',
    ],
    correctIndex: 2,
  },
  {
    text: 'Which ancient Mesopotamian people developed cuneiform writing?',
    options: ['Egyptians', 'Phoenicians', 'Minoans', 'Sumerians'],
    correctIndex: 3,
  },
  {
    text: 'In which country did the Industrial Revolution begin?',
    options: ['Great Britain', 'France', 'Germany', 'United States'],
    correctIndex: 0,
  },
  {
    text: 'Who became the first emperor of a unified China in 221 BC?',
    options: ['Kublai Khan', 'Sun Yat-sen', 'Qin Shi Huang', 'Puyi'],
    correctIndex: 2,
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
