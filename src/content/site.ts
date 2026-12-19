export const SITE = {
  name: "Soft Culture",
  tagline: "Coffee with a soft side.",
  description:
    "Soft Culture pours coffee, iced coffee, teas, mocktails and energizers — slow-pulled, softly obsessed, and poured to order.",
  categories: ["Coffee", "Iced Coffee", "Teas", "Mocktails", "Energizer"],
  nav: [
    { label: "The Pour", href: "#pour" },
    { label: "Pressed", href: "#press" },
    { label: "Menu", href: "#menu" },
    { label: "Visit", href: "#visit" },
  ],
  // Placeholder venue details — replace with the real flagship info.
  visit: {
    address: ["Flagship bar", "Opening spring 2027"],
    hours: ["Mon–Fri · 7am – 7pm", "Sat–Sun · 8am – 8pm"],
  },
  social: [
    { label: "Instagram", href: "https://instagram.com" },
    { label: "TikTok", href: "https://tiktok.com" },
    { label: "Spotify", href: "https://spotify.com" },
  ],
} as const;

export type Story = {
  index: string;
  title: string;
  drink: string;
  copy: string;
  specs: string[];
  image: { src: string; alt: string };
};

export const STORIES: Story[] = [
  {
    index: "01",
    title: "The Pull",
    drink: "Espresso",
    copy: "Eighteen grams in, thirty-six out, twenty-eight seconds. Our house blend is roasted for syrup, never for bitterness.",
    specs: ["9 bar", "93 °C", "1 : 2 ratio"],
    image: { src: "/images/pour-espresso.jpg", alt: "Espresso streaming from a bottomless portafilter" },
  },
  {
    index: "02",
    title: "The Pour",
    drink: "Iced Latte",
    copy: "Ice, cold milk, then the shot — last and slow — so every glass marbles on its way down.",
    specs: ["Double shot", "Whole or oat", "Over ice"],
    image: { src: "/images/pour-cream.jpg", alt: "Cream being poured into a glass of iced coffee" },
  },
  {
    index: "03",
    title: "The Whisk",
    drink: "Matcha",
    copy: "Stone-ground Uji matcha whisked to micro-foam, then poured over oat milk until it clouds.",
    specs: ["Ceremonial", "Uji, Kyoto", "70 °C"],
    image: { src: "/images/pour-matcha.jpg", alt: "Bright green matcha poured over ice" },
  },
  {
    index: "04",
    title: "The Float",
    drink: "Affogato",
    copy: "Vanilla soft serve under a hot shot. The swirl on our logo, finally in a cup.",
    specs: ["Soft serve", "Espresso", "Sea salt"],
    image: { src: "/images/pour-affogato.jpg", alt: "Espresso poured over scoops of ice cream in a glass" },
  },
];
