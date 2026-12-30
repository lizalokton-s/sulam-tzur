// התפריט של קפיטריה «סולם צור» — כפי שמסרה Elizabeth.
// מחיר null פירושו שהמחיר נקבע לפי בחירה (למשל סוג הלחם בכריך).
const DEFAULT_MENU = [
  // שתייה
  { id: 'sweet-drink', name: 'שתייה מתוקה', description: '', category: 'שתייה', price: 10, available: true, options: [] },
  { id: 'water', name: 'מים', description: '', category: 'שתייה', price: 6, available: true, options: [] },
  { id: 'slush-small', name: 'כוס ברד קטן', description: '', category: 'שתייה', price: 5, available: true, options: [] },
  { id: 'slush-large', name: 'כוס ברד גדול', description: '', category: 'שתייה', price: 10, available: true, options: [] },

  // כריכים
  {
    id: 'sandwich',
    name: 'כריך',
    description: 'טונה / חביתה / בולגרית, בבגט או בלחמנייה',
    category: 'כריכים',
    price: null,
    available: true,
    options: [
      {
        id: 'bread',
        label: 'לחם',
        choices: [
          { id: 'baguette', label: 'בגט', price: 15 },
          { id: 'roll', label: 'לחמנייה', price: 11 },
        ],
      },
      {
        id: 'filling',
        label: 'מילוי',
        choices: [
          { id: 'tuna', label: 'טונה', priceDelta: 0 },
          { id: 'omelette', label: 'חביתה', priceDelta: 0 },
          { id: 'bulgarian', label: 'בולגרית', priceDelta: 0 },
        ],
      },
    ],
  },

  // מאפים ופיצה
  { id: 'personal-pizza', name: 'פיצה אישית', description: 'עם רוטב וגבינה בלבד', category: 'מאפים ופיצה', price: 12, available: true, options: [] },
  {
    id: 'savory-pastry',
    name: 'מאפה מלוח',
    description: 'תפוח אדמה או גבינה',
    category: 'מאפים ופיצה',
    price: 12,
    available: true,
    options: [
      {
        id: 'filling',
        label: 'מילוי',
        choices: [
          { id: 'potato', label: 'תפוח אדמה', priceDelta: 0 },
          { id: 'cheese', label: 'גבינה', priceDelta: 0 },
        ],
      },
    ],
  },
  { id: 'pinukim', name: 'מאפה פינוקים', description: 'בורקס גבינה עם ביצה קשה ומלפפון חמוץ', category: 'מאפים ופיצה', price: 15, available: true, options: [] },
  { id: 'chocolate-croissant', name: 'קרואסון שוקולד', description: '', category: 'מאפים ופיצה', price: 12, available: true, options: [] },
  { id: 'surprise-croissant', name: 'קרואסון הפתעות', description: '', category: 'מאפים ופיצה', price: 15, available: true, options: [] },

  // אוכל חם
  { id: 'schnitzel-baguette', name: 'בגט שניצל', description: '', category: 'אוכל חם', price: 30, available: true, options: [] },
  { id: 'hotdog-roll', name: 'לחמנייה ונקניקייה', description: '', category: 'אוכל חם', price: 15, available: true, options: [] },
];

const DEFAULT_SETTINGS = {
  open: true,
  closedMessage: 'הקפיטריה סגורה כרגע להזמנות. נסו שוב מאוחר יותר.',
};

module.exports = { DEFAULT_MENU, DEFAULT_SETTINGS };
