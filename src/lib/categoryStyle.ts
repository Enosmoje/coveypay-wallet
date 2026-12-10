import {
  ArrowDownLeft,
  Car,
  Clapperboard,
  Code2,
  Globe2,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Store,
  type LucideIcon,
} from "lucide-react";

/**
 * One colour + icon per spending category. Colour is never the only signal:
 * the category name is always written next to it (colour-blind friendly).
 * Icon colours are -600/-700 on -50/-100 tints (>= 3:1 non-text contrast).
 */
export const CATEGORY_STYLE: Record<string, { icon: LucideIcon; fg: string; bg: string }> = {
  "Groceries & food": { icon: ShoppingCart, fg: "text-emerald-700", bg: "bg-emerald-50" },
  Shopping: { icon: ShoppingBag, fg: "text-amber-700", bg: "bg-amber-50" },
  Entertainment: { icon: Clapperboard, fg: "text-violet-700", bg: "bg-violet-50" },
  Travel: { icon: Car, fg: "text-sky-700", bg: "bg-sky-50" },
  Software: { icon: Code2, fg: "text-indigo-700", bg: "bg-indigo-50" },
  "Airtime & data": { icon: Smartphone, fg: "text-pink-700", bg: "bg-pink-50" },
  "In-store": { icon: Store, fg: "text-lagoon-700", bg: "bg-lagoon-100" },
  "Online purchase": { icon: Globe2, fg: "text-navy-800", bg: "bg-mist" },
  "Top-up": { icon: ArrowDownLeft, fg: "text-emerald-700", bg: "bg-emerald-50" },
};

export const categoryStyle = (c: string) => CATEGORY_STYLE[c] ?? CATEGORY_STYLE["Online purchase"];
