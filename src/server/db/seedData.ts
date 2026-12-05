// Demo content for two fictional restaurants. Names are invented.
// Prices are in toman, at roughly late-2026 Tehran/Shiraz price levels.

export interface SeedItem {
  key: string;
  nameFa: string;
  nameEn: string;
  descFa: string;
  descEn: string;
  price: number;
  prepMinutes: number;
  featured?: boolean;
  popularity: number; // relative order frequency in simulated history
}

export interface SeedCategory { nameFa: string; nameEn: string; items: SeedItem[] }

export interface SeedTenant {
  slug: string;
  nameFa: string;
  nameEn: string;
  taglineFa: string;
  taglineEn: string;
  cityFa: string;
  cityEn: string;
  emailDomain: string;
  tables: number;
  dailyOrders: [number, number];
  staff: { role: 'owner' | 'manager' | 'waiter' | 'kitchen' | 'cashier'; nameFa: string; local: string }[];
  categories: SeedCategory[];
}

export const SEED_TENANTS: SeedTenant[] = [
  {
    slug: 'zarrin-grill',
    nameFa: 'زرین گریل',
    nameEn: 'Zarrin Grill',
    taglineFa: 'هر طلایی پوشیدنی نیست.',
    taglineEn: 'Not all gold is worn.',
    cityFa: 'تهران، الهیه',
    cityEn: 'Elahiyeh, Tehran',
    emailDomain: 'zarrin.example',
    tables: 12,
    dailyOrders: [38, 62],
    staff: [
      { role: 'owner', nameFa: 'نگار صدری', local: 'owner' },
      { role: 'manager', nameFa: 'کاوه مستوفی', local: 'manager' },
      { role: 'waiter', nameFa: 'آرش نیک‌نام', local: 'waiter' },
      { role: 'waiter', nameFa: 'مهسا کریمی', local: 'waiter2' },
      { role: 'kitchen', nameFa: 'سرآشپز بهرام', local: 'kitchen' },
      { role: 'cashier', nameFa: 'پریسا رحیمی', local: 'cashier' },
    ],
    categories: [
      {
        nameFa: 'برش‌های امضادار', nameEn: 'Signature Cuts',
        items: [
          { key: 'ribeye-gold', nameFa: 'ریب‌آی ورق طلا', nameEn: 'Gold-Leaf Ribeye', descFa: 'ریب‌آی ۳۵۰ گرمی، ۴۵ روز خشک‌پیر، ورق طلای خوراکی ۲۴ عیار', descEn: '350g ribeye, 45-day dry-aged, finished with edible 24k gold leaf', price: 4_850_000, prepMinutes: 24, featured: true, popularity: 9 },
          { key: 'tomahawk', nameFa: 'توماهاوک برای دو نفر', nameEn: 'Tomahawk for Two', descFa: '۱.۲ کیلو، کره‌ی دودی، سس چیمی‌چوری', descEn: '1.2kg bone-in, smoked butter, chimichurri', price: 9_400_000, prepMinutes: 35, popularity: 3 },
          { key: 'filet', nameFa: 'فیله‌ی مینیون', nameEn: 'Filet Mignon', descFa: 'فیله‌ی ۲۵۰ گرمی، سس فلفل سیاه و کنیاک', descEn: '250g centre-cut filet, black pepper & cognac jus', price: 3_900_000, prepMinutes: 20, popularity: 8 },
          { key: 'lamb-crown', nameFa: 'تاج دنده‌ی بره', nameEn: 'The Crown — Rack of Lamb', descFa: 'دنده‌ی بره با زعفران و انار، روی سنگ مرمر', descEn: 'Saffron & pomegranate rack of lamb, served on marble', price: 4_200_000, prepMinutes: 28, featured: true, popularity: 6 },
          { key: 'wagyu-burger', nameFa: 'برگر واگیو', nameEn: 'Wagyu Burger', descFa: 'گوشت واگیو، پنیر گرویر، پیاز کاراملی', descEn: 'Wagyu patty, gruyère, caramelised onion', price: 1_950_000, prepMinutes: 16, popularity: 7 },
        ],
      },
      {
        nameFa: 'پیش‌غذا', nameEn: 'Starters',
        items: [
          { key: 'tartare', nameFa: 'تارتار گوساله', nameEn: 'Beef Tartare', descFa: 'زرده‌ی تخم‌مرغ عسلی، کیپر، نان تست', descEn: 'Cured yolk, capers, sourdough crisps', price: 1_350_000, prepMinutes: 10, popularity: 4 },
          { key: 'burrata', nameFa: 'بوراتا و انجیر', nameEn: 'Burrata & Fig', descFa: 'انجیر کبابی، عسل گون، پسته', descEn: 'Charred fig, wild honey, pistachio', price: 980_000, prepMinutes: 7, popularity: 5 },
          { key: 'soup', nameFa: 'سوپ پیاز فرانسوی', nameEn: 'French Onion Soup', descFa: 'آب‌گوشت مغز استخوان، پنیر کبابی', descEn: 'Bone-marrow broth, gratinated cheese', price: 720_000, prepMinutes: 8, popularity: 5 },
        ],
      },
      {
        nameFa: 'کنار غذا', nameEn: 'Sides',
        items: [
          { key: 'truffle-fries', nameFa: 'سیب‌زمینی ترافل', nameEn: 'Truffle Fries', descFa: 'روغن ترافل، پارمزان', descEn: 'Truffle oil, parmesan', price: 540_000, prepMinutes: 9, popularity: 8 },
          { key: 'mash', nameFa: 'پوره‌ی کره‌ای', nameEn: 'Buttered Mash', descFa: 'کره‌ی فرانسوی، تره', descEn: 'Cultured butter, chives', price: 420_000, prepMinutes: 6, popularity: 5 },
          { key: 'greens', nameFa: 'سبزیجات کبابی', nameEn: 'Charred Greens', descFa: 'بروکلینی، مارچوبه، لیمو', descEn: 'Broccolini, asparagus, lemon', price: 480_000, prepMinutes: 7, popularity: 4 },
        ],
      },
      {
        nameFa: 'دسر', nameEn: 'Desserts',
        items: [
          { key: 'saffron-cream', nameFa: 'کرم‌بروله‌ی زعفرانی', nameEn: 'Saffron Crème Brûlée', descFa: 'زعفران قائنات، گلبرگ گل محمدی', descEn: 'Qaenat saffron, rose petals', price: 520_000, prepMinutes: 5, popularity: 5 },
          { key: 'chocolate', nameFa: 'کره‌ی شکلات طلایی', nameEn: 'Golden Chocolate Sphere', descFa: 'شکلات ۷۰٪، سس کارامل داغ', descEn: '70% chocolate, hot salted caramel', price: 690_000, prepMinutes: 6, popularity: 4 },
        ],
      },
      {
        nameFa: 'نوشیدنی', nameEn: 'Drinks',
        items: [
          { key: 'pomegranate', nameFa: 'شربت انار و نعناع', nameEn: 'Pomegranate Mint Sherbet', descFa: 'انار ساوه، نعناع تازه', descEn: 'Saveh pomegranate, fresh mint', price: 290_000, prepMinutes: 3, popularity: 7 },
          { key: 'doogh', nameFa: 'دوغ محلی', nameEn: 'Herbed Doogh', descFa: 'دوغ گازدار با پونه‌ی کوهی', descEn: 'Sparkling yoghurt drink, wild mint', price: 160_000, prepMinutes: 2, popularity: 6 },
          { key: 'sparkling', nameFa: 'آب معدنی گازدار', nameEn: 'Sparkling Water', descFa: '۷۵۰ میلی‌لیتر', descEn: '750ml', price: 140_000, prepMinutes: 1, popularity: 5 },
        ],
      },
    ],
  },
  {
    slug: 'cafe-naranj',
    nameFa: 'کافه نارنج',
    nameEn: 'Café Naranj',
    taglineFa: 'قهوه، زیر درخت نارنج.',
    taglineEn: 'Coffee beneath the bitter-orange trees.',
    cityFa: 'شیراز، خیابان زند',
    cityEn: 'Zand St, Shiraz',
    emailDomain: 'naranj.example',
    tables: 8,
    dailyOrders: [45, 80],
    staff: [
      { role: 'owner', nameFa: 'سارا پارسا', local: 'owner' },
      { role: 'waiter', nameFa: 'رضا شیرازی', local: 'waiter' },
      { role: 'kitchen', nameFa: 'لیلا امینی', local: 'kitchen' },
      { role: 'cashier', nameFa: 'امید فرهادی', local: 'cashier' },
    ],
    categories: [
      {
        nameFa: 'قهوه', nameEn: 'Coffee',
        items: [
          { key: 'espresso', nameFa: 'اسپرسو', nameEn: 'Espresso', descFa: 'دبل شات، عربیکای اتیوپی', descEn: 'Double shot, Ethiopian arabica', price: 120_000, prepMinutes: 3, popularity: 9 },
          { key: 'latte', nameFa: 'لاته', nameEn: 'Latte', descFa: 'شیر بخارداده، لایه‌ی نازک فوم', descEn: 'Steamed milk, thin foam', price: 175_000, prepMinutes: 4, featured: true, popularity: 9 },
          { key: 'naranj-latte', nameFa: 'لاته‌ی بهارنارنج', nameEn: 'Orange-Blossom Latte', descFa: 'عرق بهارنارنج شیراز', descEn: 'Shiraz orange-blossom water', price: 210_000, prepMinutes: 5, featured: true, popularity: 7 },
          { key: 'cold-brew', nameFa: 'کلدبرو', nameEn: 'Cold Brew', descFa: '۱۸ ساعت دم‌آوری سرد', descEn: '18-hour cold steep', price: 190_000, prepMinutes: 2, popularity: 5 },
        ],
      },
      {
        nameFa: 'صبحانه', nameEn: 'Breakfast',
        items: [
          { key: 'omelette', nameFa: 'املت گوجه‌ی شیرازی', nameEn: 'Shirazi Tomato Omelette', descFa: 'نان سنگک تازه', descEn: 'With fresh sangak bread', price: 260_000, prepMinutes: 12, popularity: 6 },
          { key: 'shakshuka', nameFa: 'شکشوکا', nameEn: 'Shakshuka', descFa: 'تخم‌مرغ، فلفل دلمه، فتا', descEn: 'Eggs, peppers, feta', price: 320_000, prepMinutes: 14, popularity: 5 },
          { key: 'pancake', nameFa: 'پنکیک عسل و گردو', nameEn: 'Honey Walnut Pancakes', descFa: 'عسل کوهی، گردو', descEn: 'Mountain honey, walnuts', price: 290_000, prepMinutes: 11, popularity: 5 },
        ],
      },
      {
        nameFa: 'کیک و شیرینی', nameEn: 'Cakes',
        items: [
          { key: 'cheesecake', nameFa: 'چیزکیک نارنج', nameEn: 'Bitter-Orange Cheesecake', descFa: 'مارمالاد نارنج خانگی', descEn: 'House bitter-orange marmalade', price: 230_000, prepMinutes: 2, popularity: 6 },
          { key: 'carrot', nameFa: 'کیک هویج', nameEn: 'Carrot Cake', descFa: 'دارچین، کرم‌پنیر', descEn: 'Cinnamon, cream-cheese frosting', price: 210_000, prepMinutes: 2, popularity: 4 },
        ],
      },
      {
        nameFa: 'نوشیدنی سرد', nameEn: 'Cold Drinks',
        items: [
          { key: 'lemonade', nameFa: 'لیموناد ریحان', nameEn: 'Basil Lemonade', descFa: 'لیموی تازه، ریحان', descEn: 'Fresh lemon, basil', price: 160_000, prepMinutes: 3, popularity: 6 },
          { key: 'smoothie', nameFa: 'اسموتی توت‌فرنگی', nameEn: 'Strawberry Smoothie', descFa: 'ماست یونانی، عسل', descEn: 'Greek yoghurt, honey', price: 230_000, prepMinutes: 4, popularity: 4 },
        ],
      },
    ],
  },
];
