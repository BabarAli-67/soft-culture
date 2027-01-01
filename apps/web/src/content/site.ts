export const SITE = {
  name: "Soft Culture",
  tagline: "Coffee with a soft side.",
  description:
    "Soft Culture pours coffee, iced coffee, teas, mocktails and energizers — slow-pulled, softly obsessed, and poured to order.",
  categories: ["Coffee", "Iced Coffee", "Teas", "Mocktails", "Energizer"],
  // The primary navigation . `flag` names the entry in
  // src/lib/flags.ts that must be on before the link is shown, so the header
  // never links to a page that has not been built yet.
  nav: [
    { label: "Home", href: "/" },
    { label: "Menu", href: "/menu" },
    { label: "Blog", href: "/blog", flag: "blog" },
    { label: "Track Order", href: "/track-order", flag: "trackOrder" },
    { label: "Contact", href: "/contact", flag: "contact" },
  ],
  // Placeholder — replace with the shop's real WhatsApp number before go-live.
  support: { label: "Message us on WhatsApp", href: "https://wa.me/920000000000" },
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
  // Bank details for the manual / QR transfer option on the order page.
  // Replace these placeholders with the shop's real details before go-live.
  // `qr` is a static image path under apps/web/public — drop the merchant's
  // QR there and update the filename. No JazzCash / EasyPaisa referral codes.
  bankTransfer: {
    bankName: "Meezan Bank",
    accountTitle: "Soft Culture",
    accountNumber: "0000-00000000-0000",
    iban: "PK00 MEZN 0000 0000 0000 0000",
    phone: "+92 300 0000000",
    qr: "/images/pay-qr-placeholder.png",
  },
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
