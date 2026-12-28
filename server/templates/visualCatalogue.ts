import fs from 'node:fs';
import path from 'node:path';

import {
  extractIndustrySwitchTargetPhrase,
  splitUpdateSegmentsNewestFirst,
  stripNegatedAndReplacedClauses,
} from '../tools/requirementExtractor';

export type VisualCategoryKey =
  | 'ice_cream'
  | 'restaurant_food'
  | 'coffee_bakery'
  | 'clothing_retail'
  | 'general_store'
  | 'electronics_store'
  | 'beauty_wellness'
  | 'hotel_hospitality'
  | 'construction_trades'
  | 'taxi_transport'
  | 'auto_home_service'
  | 'consulting_agency';

export interface CategoryProductBlueprint {
  id: string;
  name: string;
  filterCategory: string;
  offeringType: 'signature' | 'subscription';
  tag: string;
  description: string;
  sampleUsdPrice: number;
  imagePath: string;
  imageAlt: string;
  bullets: string[];
  featured?: boolean;
  keywords: RegExp;
}

export interface GalleryPhotoItem {
  title: string;
  caption: string;
  imagePath: string;
  imageAlt: string;
}

export interface ImageDiagnosticRecord {
  category: VisualCategoryKey;
  assetPath: string;
  status: 'VERIFIED' | 'FALLBACK_APPLIED';
  detail: string;
}

export interface BusinessVisualCatalogueBundle {
  categoryKey: VisualCategoryKey;
  categoryLabel: string;
  isProductCatalogue: boolean;
  sectionTitle: string;
  sectionSubtitle: string;
  heroImagePath: string;
  heroImageAlt: string;
  heroCaption: string;
  ctaPrimaryLabel: string;
  fallbackLabel: string;
  illustrativePhotoNote: string;
  catalogueItems: CategoryProductBlueprint[];
  galleryItems: GalleryPhotoItem[];
  diagnostics: ImageDiagnosticRecord[];
}

const PUBLIC_ROOT = (() => {
  const candidates = [
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), 'dist'),
  ];
  return candidates.find((dir) => fs.existsSync(dir)) || candidates[0];
})();
const recentImageDiagnostics: ImageDiagnosticRecord[] = [];

export function getRecentImageAssetDiagnostics(): ImageDiagnosticRecord[] {
  return [...recentImageDiagnostics];
}

function recordDiagnostic(rec: ImageDiagnosticRecord) {
  recentImageDiagnostics.push(rec);
  if (recentImageDiagnostics.length > 60) {
    recentImageDiagnostics.splice(0, recentImageDiagnostics.length - 60);
  }
}

export function verifyIndustryAssetPath(
  assetPath: string,
  fallbackAssetPath: string,
  category: VisualCategoryKey
): { resolvedPath: string; diagnostic: ImageDiagnosticRecord } {
  const normalized = String(assetPath || '').trim();
  const relPath = normalized.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_ROOT, relPath);
  if (normalized.startsWith('/assets/') && fs.existsSync(fullPath)) {
    const diag: ImageDiagnosticRecord = {
      category,
      assetPath: normalized,
      status: 'VERIFIED',
      detail: `Verified local photography asset (${relPath}) on disk.`,
    };
    recordDiagnostic(diag);
    return { resolvedPath: normalized, diagnostic: diag };
  }

  const fbRel = fallbackAssetPath.replace(/^\/+/, '');
  const fbFull = path.resolve(PUBLIC_ROOT, fbRel);
  const resolvedFallback = fs.existsSync(fbFull) ? fallbackAssetPath : '/assets/industry/consulting_office.jpg';
  const diag: ImageDiagnosticRecord = {
    category,
    assetPath: normalized || '(empty)',
    status: 'FALLBACK_APPLIED',
    detail: `Asset "${normalized}" missing on disk; fell back cleanly to verified "${resolvedFallback}".`,
  };
  console.warn(`[PHOENIX IMAGE ASSET] ${diag.detail}`);
  recordDiagnostic(diag);
  return { resolvedPath: resolvedFallback, diagnostic: diag };
}

function classifyVisualCategorySlice(rawSlice: string): VisualCategoryKey | null {
  const slice = String(rawSlice || '').trim();
  if (!slice) return null;

  const targetSwitch = extractIndustrySwitchTargetPhrase(slice);
  const candidates = targetSwitch
    ? [targetSwitch, stripNegatedAndReplacedClauses(slice)]
    : [stripNegatedAndReplacedClauses(slice)];

  for (const candidate of candidates) {
    const combined = candidate.toLowerCase();
    if (!combined) continue;

    if (/\b(ice\s*cream|gelato|sorbet|frozen\s+yogurt|sundae|paletas?|waffle\s+cone|scoop\s+shop)\b/i.test(combined)) {
      return 'ice_cream';
    }
    if (/\b(bakery|bakeshop|bake\s+shop|pastry|pastries|bread|cake|cupcake|croissant|baking|confectionery|coffee|cafe|espresso|roast)\b/i.test(combined)) {
      return 'coffee_bakery';
    }
    if (/\b(restaurant|bistro|eatery|diner|food\s+truck|food\s+(?:business|store|shop|service|delivery|brand)|food|grill|kitchen|catering|meal|lunch|dinner|jollof|dishes|menu)\b/i.test(combined)) {
      return 'restaurant_food';
    }
    if (/\b(electronics?|smartphones?|mobile\s+phones?|phone\s+shop|laptops?|computers?|televisions?|smart\s*tv|gadgets?|headphones?|tech\s+store|tech\s+shop|appliances?)\b/i.test(combined)) {
      return 'electronics_store';
    }
    if (/\b(fashion|clothing|clothes|boutique|apparel|garment|dress|shirt|bags?|handbag|footwear|shoes?|sandals?|tailor|smocks?|fugu|textile|wear)\b/i.test(combined)) {
      return 'clothing_retail';
    }
    if (/\b(salon|barber|beauty|spa|wellness|skincare|massage|hair|nails|grooming|makeup|cosmetics)\b/i.test(combined)) {
      return 'beauty_wellness';
    }
    if (/\b(hotel|resort|guesthouse|guest\s+house|lodge|motel|hostel|hospitality|bed\s+and\s+breakfast)\b/i.test(combined)) {
      return 'hotel_hospitality';
    }
    if (/\b(construction|contractor|civil\s+engineering|renovation|architecture|roofing|masonry|structural\s+work|builders?|building\s+(?:company|firm|contractors?))\b/i.test(combined)) {
      return 'construction_trades';
    }
    if (/\b(detailing|car\s*wash|auto\s*care|automotive|cleaning|laundry|plumbing|electrician|handyman|landscaping|home\s*service|repair|maintenance)\b/i.test(combined)) {
      return 'auto_home_service';
    }
    if (/\b(taxi|cab|ride[-\s]?hail(?:ing)?|transport(?:ation)?|fleet|chauffeur|airport\s+transfer|shuttle|courier|logistics|dispatch|freight|parcel\s+delivery|package\s+delivery|delivery\s+(?:company|service|business|fleet|app|rider|driver))\b/i.test(combined)) {
      return 'taxi_transport';
    }
    if (/\b(economy\s+store|general\s+store|grocery(?:\s+store)?|supermarket|mini[-\s]?mart|provision\s+store|variety\s+store|discount\s+store|department\s+store|store|shop|e-?commerce|retail|merchandise|catalogue|catalog)\b/i.test(combined)) {
      return 'general_store';
    }
  }
  return null;
}

export function detectVisualCategory(
  goal: string,
  businessType = '',
  businessName = ''
): VisualCategoryKey {
  const segments = splitUpdateSegmentsNewestFirst(goal);
  // Check explicit [Continuation Update] segments newest-first so an industry switch overrides prior industry text
  if (segments.length > 1) {
    for (const updateSeg of segments.slice(0, -1)) {
      const matched = classifyVisualCategorySlice(updateSeg);
      if (matched) return matched;
    }
  }

  const fromType = classifyVisualCategorySlice(businessType);
  if (fromType) return fromType;

  const baseGoal = segments[segments.length - 1] || goal;
  const fromGoal = classifyVisualCategorySlice(baseGoal);
  if (fromGoal) return fromGoal;

  const fromName = classifyVisualCategorySlice(businessName);
  if (fromName) return fromName;

  return 'consulting_agency';
}

export function resolveBusinessVisualCatalogue({
  goal,
  businessType = '',
  businessName = '',
  locationLabel = 'your local market',
  currencyCode = 'USD',
}: {
  goal: string;
  businessType?: string;
  businessName?: string;
  locationLabel?: string;
  currencyCode?: string;
}): BusinessVisualCatalogueBundle {
  const categoryKey = detectVisualCategory(goal, businessType, businessName);
  const brand = businessName.trim() || 'Your Business';
  const loc = locationLabel.trim() || 'your local area';
  const combined = `${goal || ''} ${businessType || ''}`.toLowerCase();
  const diagnostics: ImageDiagnosticRecord[] = [];

  const checkAsset = (assetPath: string, fallbackPath: string): string => {
    const res = verifyIndustryAssetPath(assetPath, fallbackPath, categoryKey);
    diagnostics.push(res.diagnostic);
    return res.resolvedPath;
  };

  if (categoryKey === 'ice_cream') {
    const heroImg = checkAsset('/assets/industry/ice_cream_hero.jpg', '/assets/industry/coffee_restaurant.jpg');
    const items: CategoryProductBlueprint[] = [
      {
        id: 'ic-1',
        name: 'Double Scoop Waffle Cone',
        filterCategory: 'Cones & Cups',
        offeringType: 'signature',
        tag: 'Best Seller',
        description: 'Crisp house-rolled waffle cone topped with two generous scoops of strawberry swirl and Madagascar vanilla bean.',
        sampleUsdPrice: 4.5,
        imagePath: checkAsset('/assets/industry/ice_cream_cones.jpg', heroImg),
        imageAlt: 'Two crisp waffle cones filled with strawberry and vanilla bean ice cream scoops',
        featured: true,
        bullets: ['Choice of 2 artisan flavors', 'Freshly baked waffle cone', 'Optional fruit or nut garnish'],
        keywords: /\b(cone|waffle|scoop|vanilla|strawberry)\b/i,
      },
      {
        id: 'ic-2',
        name: 'Dark Chocolate Fudge Sundae Cup',
        filterCategory: 'Sundaes & Specials',
        offeringType: 'signature',
        tag: 'Rich Treat',
        description: 'Velvety dark chocolate gelato layered with warm fudge sauce, whipped cream, and roasted pistachios & hazelnuts.',
        sampleUsdPrice: 6.0,
        imagePath: checkAsset('/assets/industry/ice_cream_sundae.jpg', heroImg),
        imageAlt: 'Dark chocolate fudge ice cream sundae cup with whipped cream and chopped nuts',
        bullets: ['Warm chocolate fudge drizzle', 'Crunchy roasted nut topping', 'Served in chilled takeaway cup'],
        keywords: /\b(sundae|chocolate|fudge|nut|topping|brownie)\b/i,
      },
      {
        id: 'ic-3',
        name: 'Fresh Mango & Mint Sorbet Cup',
        filterCategory: 'Cones & Cups',
        offeringType: 'signature',
        tag: 'Dairy-Free',
        description: 'Bright, refreshing tropical mango sorbet finished with garden mint—light and naturally fruit-forward.',
        sampleUsdPrice: 4.0,
        imagePath: checkAsset('/assets/industry/ice_cream_sorbet.jpg', heroImg),
        imageAlt: 'Ceramic cup of golden mango sorbet garnished with fresh mint leaves',
        bullets: ['100% fruit-based & dairy-free', 'Zero artificial colorings', 'Available in single or double cup'],
        keywords: /\b(sorbet|mango|fruit|cup|vegan|dairy)\b/i,
      },
      {
        id: 'ic-4',
        name: 'Family Take-Home Gelato Tub (500ml)',
        filterCategory: 'Take-Home Tubs',
        offeringType: 'subscription',
        tag: 'Sharing Pack',
        description: 'Insulated 500ml tub packed fresh from our counter—mix up to two flavors for home gatherings or weekend treats.',
        sampleUsdPrice: 12.0,
        imagePath: checkAsset('/assets/industry/ice_cream_tubs.jpg', heroImg),
        imageAlt: 'Chilled counter tubs of vanilla, strawberry, pistachio, and chocolate ice cream',
        bullets: ['Serves 4–5 portions cleanly', 'Insulated cold-pack sleeve', 'Pre-order for pickup or delivery'],
        keywords: /\b(tub|pint|quart|pack|box|party|family)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Ice Cream & Gelato Shop',
      isProductCatalogue: true,
      sectionTitle: `Ice Cream Menu & Product Catalogue (${currencyCode})`,
      sectionSubtitle: `Sample menu showcase for ${brand} (${loc}). Illustrative starter prices are clearly labeled—swap photos, edit flavors, or set your exact prices anytime.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative ice cream shop display counter with chilled gelato tubs and waffle cones`,
      heroCaption: 'Artisan scoops, crisp waffle cones, sundaes & chilled take-home tubs',
      ctaPrimaryLabel: 'Browse Ice Cream Menu',
      fallbackLabel: 'Ice Cream Counter & Menu Placeholder — Upload your shop photo',
      illustrativePhotoNote: 'Illustrative sample ice cream photography shown for preview. Upload your own counter and product photos anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'restaurant_food') {
    const heroImg = checkAsset('/assets/industry/restaurant_dish.jpg', '/assets/industry/coffee_restaurant.jpg');
    const cafeImg = checkAsset('/assets/industry/coffee_restaurant.jpg', heroImg);
    const items: CategoryProductBlueprint[] = [
      {
        id: 'rest-1',
        name: 'Signature Herb-Grilled Platter & Spiced Rice',
        filterCategory: 'Main Dishes',
        offeringType: 'signature',
        tag: 'Chef Special',
        description: 'Flame-grilled seasoned protein served over fragrant golden rice with roasted vegetables, crisp greens, and house sauce.',
        sampleUsdPrice: 14.0,
        imagePath: checkAsset('/assets/industry/restaurant_platter.jpg', heroImg),
        imageAlt: 'Plated grilled herb dish with seasoned yellow rice, roasted vegetables, and side salad',
        featured: true,
        bullets: ['Cooked fresh to order', 'Includes roasted vegetables & dip', 'Available for dine-in or takeaway'],
        keywords: /\b(grill|chicken|fish|rice|jollof|platter|main|meal|lunch|dinner)\b/i,
      },
      {
        id: 'rest-2',
        name: 'Chilled Citrus & Rosemary Refresher',
        filterCategory: 'Drinks',
        offeringType: 'signature',
        tag: 'House Drink',
        description: 'Sparkling pressed citrus cooler infused with fresh garden rosemary and lime—served over crystal ice.',
        sampleUsdPrice: 4.5,
        imagePath: checkAsset('/assets/industry/restaurant_drink.jpg', heroImg),
        imageAlt: 'Chilled glass of sparkling citrus drink with lemon slices and fresh rosemary',
        bullets: ['Pressed fresh daily', 'Low-sugar natural botanicals', 'Pairs with grilled mains'],
        keywords: /\b(drink|juice|beverage|lemonade|cocktail|mocktail|soda|water|tea)\b/i,
      },
      {
        id: 'rest-3',
        name: 'Warm Artisanal Pastry & Espresso Pairing',
        filterCategory: 'Sides & Bakery',
        offeringType: 'signature',
        tag: 'All-Day Bite',
        description: 'Flaky golden butter pastries served warm alongside freshly pulled specialty coffee or spiced tea.',
        sampleUsdPrice: 7.5,
        imagePath: checkAsset('/assets/industry/restaurant_pastry.jpg', cafeImg),
        imageAlt: 'Fresh baked golden croissants and pour-over coffee on timber counter',
        bullets: ['Baked each morning in small batches', 'Ideal for breakfast or light lunch', 'Takeaway box available'],
        keywords: /\b(pastry|croissant|bread|starter|side|dessert|coffee|breakfast)\b/i,
      },
      {
        id: 'rest-4',
        name: 'Shared Group Dining & Catering Tray',
        filterCategory: 'Group Dining',
        offeringType: 'subscription',
        tag: 'Group Feast',
        description: 'Balanced group platter crafted for families, studio lunches, or weekend table bookings.',
        sampleUsdPrice: 32.0,
        imagePath: cafeImg,
        imageAlt: 'Warm sunlit restaurant dining space and counter service area',
        bullets: ['Generous portions for 2–4 guests', 'Custom spice & dietary preferences', 'Pre-book dining table or pickup'],
        keywords: /\b(catering|group|family|tray|feast|table|event|party)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Restaurant & Dining',
      isProductCatalogue: true,
      sectionTitle: `Restaurant Menu & Pricing (${currencyCode})`,
      sectionSubtitle: `Illustrative food & drink menu for ${brand} (${loc}). Edit dish names, update prices, or upload your kitchen photos anytime.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative restaurant table presentation with plated grilled meal and citrus drink`,
      heroCaption: 'Freshly plated meals, signature drinks & welcoming dine-in service',
      ctaPrimaryLabel: 'Explore Food Menu',
      fallbackLabel: 'Restaurant Dining & Dish Placeholder — Upload your kitchen photo',
      illustrativePhotoNote: 'Illustrative sample food photography shown for preview. Replace with your own kitchen and dining photos anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'coffee_bakery') {
    const heroImg = checkAsset('/assets/industry/coffee_restaurant.jpg', '/assets/industry/restaurant_dish.jpg');
    const items: CategoryProductBlueprint[] = [
      {
        id: 'cb-1',
        name: 'Single-Origin Pour Over & Butter Croissant',
        filterCategory: 'Bakery & Coffee',
        offeringType: 'signature',
        tag: 'Best Seller',
        description: 'Freshly brewed specialty roast paired with a flaky laminated butter croissant.',
        sampleUsdPrice: 8.5,
        imagePath: checkAsset('/assets/industry/restaurant_pastry.jpg', heroImg),
        imageAlt: 'Freshly brewed pour-over coffee beside golden butter croissants on wooden counter',
        featured: true,
        bullets: ['Hand-poured single-origin roast', 'Warm laminated butter pastry', 'Ready for pickup in 10 mins'],
        keywords: /\b(coffee|espresso|latte|croissant|pastry|bread|cake|cupcake)\b/i,
      },
      {
        id: 'cb-2',
        name: 'Studio Morning Pastry Box (12 Assorted)',
        filterCategory: 'Group Boxes',
        offeringType: 'subscription',
        tag: 'Most Popular',
        description: 'Curated box of 12 artisan pastries and cakes ideal for office meetings, celebrations, and family mornings.',
        sampleUsdPrice: 34.0,
        imagePath: heroImg,
        imageAlt: 'Artisan cafe counter with freshly baked pastries and espresso bar',
        bullets: ['Assorted signature bakes', 'Protective presentation box', 'Scheduled delivery across ' + loc],
        keywords: /\b(box|cake|celebration|dozen|assorted|catering|event)\b/i,
      },
      {
        id: 'cb-3',
        name: 'Savory Cafe Plate & Fresh Drink',
        filterCategory: 'Cafe Plates',
        offeringType: 'signature',
        tag: 'Lunch Favorite',
        description: 'Wholesome midday café plate with seasoned rice, grilled protein, greens, and house dressing.',
        sampleUsdPrice: 15.0,
        imagePath: checkAsset('/assets/industry/restaurant_platter.jpg', heroImg),
        imageAlt: 'Savory cafe lunch platter on oak dining table',
        bullets: ['Prepared fresh daily', 'Balanced dine-in or takeaway option', 'Dietary requests accommodated'],
        keywords: /\b(lunch|plate|sandwich|savory|meal|salad)\b/i,
      },
      {
        id: 'cb-4',
        name: 'Sparkling Citrus Refresher',
        filterCategory: 'Drinks',
        offeringType: 'signature',
        tag: 'Cold Brew & Tea',
        description: 'Crisp iced botanical citrus drink crafted with fresh lemon and aromatic herbs.',
        sampleUsdPrice: 5.0,
        imagePath: checkAsset('/assets/industry/restaurant_drink.jpg', heroImg),
        imageAlt: 'Chilled glass of sparkling citrus iced beverage with lemon and rosemary',
        bullets: ['Served chilled over ice', 'Natural citrus infusion', 'Available sweetened or unsweetened'],
        keywords: /\b(iced|cold|drink|tea|tonic|juice|refresher)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Coffee Shop & Bakery',
      isProductCatalogue: true,
      sectionTitle: `Bakery & Cafe Catalogue (${currencyCode})`,
      sectionSubtitle: `Featured bakes, specialty drinks, and group boxes for ${brand} (${loc}).`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative specialty coffee and pastry bar interior`,
      heroCaption: 'Freshly brewed coffee, daily bakes & celebration boxes',
      ctaPrimaryLabel: 'Explore Menu & Prices',
      fallbackLabel: 'Cafe & Bakery Photo Placeholder — Upload your storefront photo',
      illustrativePhotoNote: 'Illustrative sample cafe & bakery photography shown for preview. Upload your real product photos anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'clothing_retail') {
    const heroImg = checkAsset('/assets/industry/retail_fashion.jpg', '/assets/industry/fashion_apparel.jpg');
    const items: CategoryProductBlueprint[] = [
      {
        id: 'cl-1',
        name: 'Tailored Terracotta Linen Shirt',
        filterCategory: 'Apparel',
        offeringType: 'signature',
        tag: 'New Arrival',
        description: 'Breathable woven linen button-down tailored for crisp everyday wear and warm-weather comfort.',
        sampleUsdPrice: 38.0,
        imagePath: checkAsset('/assets/industry/fashion_shirts.jpg', heroImg),
        imageAlt: 'Tailored terracotta and cream linen shirts hanging on wooden hangers',
        featured: true,
        bullets: ['100% breathable natural linen', 'Available in S, M, L, XL', 'Easy local pickup or courier delivery'],
        keywords: /\b(shirt|top|blouse|jacket|blazer|linen|polo|tee|smock|fugu)\b/i,
      },
      {
        id: 'cl-2',
        name: 'Artisan Full-Grain Crossbody Tote Bag',
        filterCategory: 'Accessories',
        offeringType: 'signature',
        tag: 'Signature Piece',
        description: 'Structured tan leather everyday bag featuring reinforced handles, brass hardware, and detachable strap.',
        sampleUsdPrice: 65.0,
        imagePath: checkAsset('/assets/industry/fashion_bag.jpg', heroImg),
        imageAlt: 'Structured tan leather crossbody tote bag on sandstone counter',
        bullets: ['Fits daily essentials & tablet', 'Adjustable crossbody strap', 'Reinforced stitched finish'],
        keywords: /\b(bag|tote|purse|wallet|belt|accessory|accessories|leather)\b/i,
      },
      {
        id: 'cl-3',
        name: 'Minimalist Leather Double-Strap Sandals',
        filterCategory: 'Footwear',
        offeringType: 'signature',
        tag: 'Everyday Pair',
        description: 'Hand-finished tan leather sandals with cushioned footbed designed for all-day comfort.',
        sampleUsdPrice: 42.0,
        imagePath: checkAsset('/assets/industry/fashion_footwear.jpg', heroImg),
        imageAlt: 'Minimalist tan leather double-strap sandals on warm stone',
        bullets: ['Cushioned ergonomic sole', 'Full-grain supple leather straps', 'Sizing fit check before dispatch'],
        keywords: /\b(shoe|sandal|slipper|boot|heel|sneaker|footwear)\b/i,
      },
      {
        id: 'cl-4',
        name: 'Seasonal Linen Dress & Capsule Set',
        filterCategory: 'Apparel',
        offeringType: 'subscription',
        tag: 'Curated Look',
        description: 'Relaxed silhouette boutique dresses and coordinated sets crafted for effortless day-to-evening dressing.',
        sampleUsdPrice: 54.0,
        imagePath: checkAsset('/assets/industry/fashion_dresses.jpg', heroImg),
        imageAlt: 'Boutique garment rack displaying neutral and earth-toned linen dresses',
        bullets: ['Limited small-batch boutique run', 'Size consultation via inquiry', 'Gift wrapping available'],
        keywords: /\b(dress|gown|skirt|set|outfit|bundle|capsule|collection)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Clothing & Fashion Store',
      isProductCatalogue: true,
      sectionTitle: `Clothing & Accessories Catalogue (${currencyCode})`,
      sectionSubtitle: `Featured apparel, bags, and footwear for ${brand} (${loc}). Edit styles, update sizes & prices, or upload your own lookbook photos anytime.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative contemporary clothing boutique interior with curated racks and accessories`,
      heroCaption: 'Curated apparel, handcrafted leather bags & everyday footwear',
      ctaPrimaryLabel: 'Shop Collection',
      fallbackLabel: 'Fashion Boutique Placeholder — Upload your product photo',
      illustrativePhotoNote: 'Illustrative sample apparel photography shown for preview. Upload your own product photos anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'general_store') {
    const heroImg = checkAsset('/assets/industry/retail_fashion.jpg', '/assets/industry/consulting_office.jpg');
    const items: CategoryProductBlueprint[] = [
      {
        id: 'gs-1',
        name: 'Everyday Essentials & Storefront Favorites',
        filterCategory: 'Daily Essentials',
        offeringType: 'signature',
        tag: 'Best Seller',
        description: `Core household, personal, and daily-need items stocked for quick local pickup in ${loc}.`,
        sampleUsdPrice: 12.0,
        imagePath: heroImg,
        imageAlt: 'Well-organized retail store display shelves with curated everyday goods',
        featured: true,
        bullets: ['Ready for immediate pickup or delivery', 'Clear shelf pricing with no hidden fees', `Stocked fresh for ${loc} shoppers`],
        keywords: /\b(essential|household|daily|provision|grocery|general|soap|rice|oil|pack)\b/i,
      },
      {
        id: 'gs-2',
        name: 'Chilled Beverages & Refreshment Pack',
        filterCategory: 'Drinks & Pantry',
        offeringType: 'signature',
        tag: 'Pantry Pick',
        description: 'Popular cold drinks, bottled refreshments, and grab-and-go snacks ready at the counter.',
        sampleUsdPrice: 6.5,
        imagePath: checkAsset('/assets/industry/restaurant_drink.jpg', heroImg),
        imageAlt: 'Chilled citrus beverage and fresh pantry counter item',
        bullets: ['Single or multi-pack options', 'Chilled & shelf-stable stock', 'Fast counter checkout'],
        keywords: /\b(drink|beverage|juice|water|snack|pantry|food|sugar|tea|milk)\b/i,
      },
      {
        id: 'gs-3',
        name: 'Portable Tech & Everyday Accessories',
        filterCategory: 'Home & Gear',
        offeringType: 'signature',
        tag: 'Value Gear',
        description: 'Practical everyday gadgets, audio gear, and utility accessories selected for reliable daily value.',
        sampleUsdPrice: 28.0,
        imagePath: checkAsset('/assets/industry/electronics_audio.jpg', heroImg),
        imageAlt: 'Everyday personal accessories and wireless audio gear on oak store counter',
        bullets: ['Tested quality everyday items', 'Great value starter pricing', 'In-store inspection before pickup'],
        keywords: /\b(gear|tech|accessory|accessories|gadget|cable|audio|lamp|battery)\b/i,
      },
      {
        id: 'gs-4',
        name: 'Economy Family Value Bundle',
        filterCategory: 'Value Bundles',
        offeringType: 'subscription',
        tag: 'Economy Saver',
        description: `Curated economy multi-item pack combining high-demand store staples at a bundle rate for ${loc} households.`,
        sampleUsdPrice: 45.0,
        imagePath: checkAsset('/assets/industry/fashion_bag.jpg', heroImg),
        imageAlt: 'Curated carryall tote and packaged store goods ready for customer pickup',
        bullets: ['Bundled household staples for extra savings', 'Custom swap options via inquiry', 'Same-day local dispatch available'],
        keywords: /\b(bundle|economy|family|bag|box|combo|pack|saver|wholesale)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Retail & Economy Store',
      isProductCatalogue: true,
      sectionTitle: `Store Catalogue & Product Pricing (${currencyCode})`,
      sectionSubtitle: `Featured store merchandise and value bundles for ${brand} (${loc}). Edit product names, prices, or upload real photos of your shelves anytime.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative bright retail storefront shelves and product counter`,
      heroCaption: 'Everyday essentials, pantry picks, practical gear & economy bundles',
      ctaPrimaryLabel: 'Browse Store Catalogue',
      fallbackLabel: 'Storefront Shelf Placeholder — Upload your shop photo',
      illustrativePhotoNote: 'Illustrative sample retail store photography shown for preview. Upload real photos of your shelves and products anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'electronics_store') {
    const heroImg = checkAsset('/assets/industry/electronics_devices.jpg', '/assets/industry/consulting_office.jpg');
    const items: CategoryProductBlueprint[] = [
      {
        id: 'el-1',
        name: '14" Pro Ultrabook Laptop (16GB / 512GB)',
        filterCategory: 'Laptops',
        offeringType: 'signature',
        tag: 'Featured Spec',
        description: 'Slim aluminum-chassis ultrabook with crisp anti-glare display, fast NVMe storage, and all-day battery.',
        sampleUsdPrice: 790.0,
        imagePath: checkAsset('/assets/industry/electronics_laptop.jpg', heroImg),
        imageAlt: 'Slim silver ultrabook laptop open on light oak display table',
        featured: true,
        bullets: ['16GB RAM · 512GB SSD storage', 'Backlit keyboard & USB-C fast charge', '1-year starter store warranty check'],
        keywords: /\b(laptop|notebook|macbook|computer|pc|desktop|ultrabook)\b/i,
      },
      {
        id: 'el-2',
        name: 'Flagship 5G Smartphone (128GB Unlocked)',
        filterCategory: 'Phones',
        offeringType: 'signature',
        tag: 'Best Seller',
        description: 'Edge-to-edge OLED display smartphone with pro dual-camera system, fast charging, and local network compatibility.',
        sampleUsdPrice: 480.0,
        imagePath: checkAsset('/assets/industry/electronics_phone.jpg', heroImg),
        imageAlt: 'Modern sleek black smartphone resting on oak showroom desk',
        bullets: ['Unlocked dual-SIM ready', 'Bright OLED HDR screen', 'Includes protective setup check'],
        keywords: /\b(phone|smartphone|iphone|samsung|android|mobile|tablet)\b/i,
      },
      {
        id: 'el-3',
        name: 'Noise-Canceling Headphones & Smart Audio Kit',
        filterCategory: 'Accessories',
        offeringType: 'signature',
        tag: 'Audio & Wearables',
        description: 'Matte-black wireless over-ear headphones paired with smart wrist notifications and 30-hour battery life.',
        sampleUsdPrice: 185.0,
        imagePath: checkAsset('/assets/industry/electronics_audio.jpg', heroImg),
        imageAlt: 'Matte black wireless over-ear headphones and smartwatch on oak table',
        bullets: ['Active noise cancellation', 'USB-C quick charge cable included', 'Bluetooth 5.3 multipoint pairing'],
        keywords: /\b(headphone|earbud|audio|speaker|watch|smartwatch|accessory|charger|cable)\b/i,
      },
      {
        id: 'el-4',
        name: '55" Ultra-HD 4K Smart Television',
        filterCategory: 'Televisions',
        offeringType: 'subscription',
        tag: 'Home Display',
        description: 'Ultra-thin bezel 4K UHD smart display built for streaming apps, living rooms, and office presentation walls.',
        sampleUsdPrice: 540.0,
        imagePath: checkAsset('/assets/industry/electronics_tv.jpg', heroImg),
        imageAlt: 'Ultra-thin 4K Smart Television mounted on clean modern showroom wall',
        bullets: ['4K HDR resolution & 3x HDMI ports', 'Built-in Wi-Fi streaming apps', 'In-store inspection & delivery option'],
        keywords: /\b(tv|television|monitor|screen|display|projector|4k)\b/i,
      },
    ];
    return {
      categoryKey,
      categoryLabel: 'Electronics & Tech Store',
      isProductCatalogue: true,
      sectionTitle: `Electronics Product Catalogue (${currencyCode})`,
      sectionSubtitle: `Phones, laptops, televisions, and accessories at ${brand} (${loc}). Update specs, prices, or upload genuine unit photos anytime.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative electronics showroom displaying laptops, smartphones, headphones, and smart TV`,
      heroCaption: 'Verified laptops, smartphones, televisions & everyday tech accessories',
      ctaPrimaryLabel: 'Browse Tech Catalogue',
      fallbackLabel: 'Electronics Showroom Placeholder — Upload your product photo',
      illustrativePhotoNote: 'Illustrative sample electronics photography shown for preview. Upload real photos of your stock units anytime.',
      catalogueItems: items,
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'construction_trades') {
    const heroImg = checkAsset('/assets/industry/construction_site.jpg', '/assets/industry/consulting_office.jpg');
    const bldgImg = checkAsset('/assets/industry/construction_building.jpg', heroImg);
    const engImg = checkAsset('/assets/industry/construction_engineering.jpg', heroImg);
    return {
      categoryKey,
      categoryLabel: 'Construction & Engineering',
      isProductCatalogue: false,
      sectionTitle: `Core Construction Services & Project Scopes (${currencyCode})`,
      sectionSubtitle: `Project capabilities and consultation scopes for ${brand} (${loc}). Quotes are scoped after site inspection.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative commercial and residential building project with engineers reviewing plans`,
      heroCaption: 'Residential builds, commercial structural works & site supervision',
      ctaPrimaryLabel: 'View Service Scopes',
      fallbackLabel: 'Construction Project Placeholder — Upload your site photo',
      illustrativePhotoNote: 'Illustrative sample architectural & construction photography shown for preview. Upload photos of your completed projects anytime.',
      catalogueItems: [
        {
          id: 'con-1',
          name: 'Residential New Builds & Structural Works',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'Turnkey Build',
          description: `Full foundation-to-finishing residential construction in ${loc} with transparent milestone schedules and materials tracking.`,
          sampleUsdPrice: 0,
          imagePath: bldgImg,
          imageAlt: 'Modern multi-story concrete and brick residential building exterior',
          featured: true,
          bullets: ['Site surveying & structural foundation', 'Quality-checked concrete & masonry', 'Weekly owner progress reports'],
          keywords: /\b(residential|house|home|build|foundation)\b/i,
        },
        {
          id: 'con-2',
          name: 'Commercial Renovation & Fit-Out',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'Commercial',
          description: 'Office, retail, and mixed-use structural remodeling, interior partitioning, and mechanical/electrical upgrades.',
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Commercial mixed-use construction site with organized staging and scaffolding',
          bullets: ['Minimal disruption project phasing', 'Safety-compliant scaffolding & site control', 'Code & permit coordination support'],
          keywords: /\b(commercial|office|renovation|remodel|fit-out)\b/i,
        },
        {
          id: 'con-3',
          name: 'Engineering Supervision & Bill of Quantities',
          filterCategory: 'Consultation',
          offeringType: 'subscription',
          tag: 'Site Advisory',
          description: 'Dedicated civil engineering oversight, architectural blueprint review, and itemized material estimation before breaking ground.',
          sampleUsdPrice: 0,
          imagePath: engImg,
          imageAlt: 'Construction engineers in safety vests reviewing architectural blueprints on site',
          bullets: ['Blueprint & structural feasibility audit', 'Itemized Bill of Quantities (BoQ)', 'On-site quality inspection visits'],
          keywords: /\b(engineering|blueprint|boq|supervision|quote|inspection)\b/i,
        },
      ],
      galleryItems: [
        {
          title: 'Multi-Story Structural Delivery',
          caption: 'Reinforced concrete & modern facade finishing',
          imagePath: bldgImg,
          imageAlt: 'Completed concrete and glass residential facade wing',
        },
        {
          title: 'On-Site Blueprint & Quality Oversight',
          caption: 'Dedicated engineering checks at every build milestone',
          imagePath: engImg,
          imageAlt: 'Site engineers inspecting architectural drawings outdoors',
        },
        {
          title: 'Full-Scale Commercial Staging',
          caption: 'Organized safety barriers and active equipment coordination',
          imagePath: heroImg,
          imageAlt: 'Wide architectural view of active commercial building project',
        },
      ],
      diagnostics,
    };
  }

  if (categoryKey === 'hotel_hospitality') {
    const heroImg = checkAsset('/assets/industry/beauty_wellness.jpg', '/assets/industry/consulting_office.jpg');
    const loungeImg = checkAsset('/assets/industry/coffee_restaurant.jpg', heroImg);
    const diningImg = checkAsset('/assets/industry/restaurant_dish.jpg', loungeImg);
    return {
      categoryKey,
      categoryLabel: 'Hotel & Hospitality',
      isProductCatalogue: false,
      sectionTitle: `Rooms, Hospitality & Guest Packages (${currencyCode})`,
      sectionSubtitle: `Accommodation and guest hospitality highlights for ${brand} (${loc}).`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative bright boutique hotel suite vanity and relaxation lounge`,
      heroCaption: 'Calm guest suites, fresh dining & attentive local hospitality',
      ctaPrimaryLabel: 'Explore Rooms & Packages',
      fallbackLabel: 'Hotel & Suite Placeholder — Upload your property photo',
      illustrativePhotoNote: 'Illustrative sample hospitality photography shown for preview. Upload real photos of your rooms and grounds anytime.',
      catalogueItems: [
        {
          id: 'hot-1',
          name: 'Standard & Executive Guest Suites',
          filterCategory: 'Rooms & Stays',
          offeringType: 'signature',
          tag: 'Guest Rooms',
          description: `Quiet, sunlit rooms with private stone-finished bathrooms, crisp linens, and high-speed Wi-Fi in ${loc}.`,
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Sunlit boutique guest bathroom vanity with brass mirrors and fresh linens',
          featured: true,
          bullets: ['Private ensuite bath & linen service', 'High-speed Wi-Fi & workspace nook', 'Flexible check-in coordination'],
          keywords: /\b(room|suite|stay|night|bed|accommodation)\b/i,
        },
        {
          id: 'hot-2',
          name: 'In-House Dining & Morning Lounge',
          filterCategory: 'Dining & Events',
          offeringType: 'signature',
          tag: 'Dining & Cafe',
          description: 'Freshly prepared breakfast plates, specialty espresso, and relaxed all-day dining for hotel guests and visitors.',
          sampleUsdPrice: 0,
          imagePath: diningImg,
          imageAlt: 'Freshly plated gourmet meal and chilled beverage in hotel dining area',
          bullets: ['Daily hot breakfast options', 'Specialty coffee & cold drinks bar', 'Room delivery available on request'],
          keywords: /\b(breakfast|dining|meal|restaurant|lounge)\b/i,
        },
        {
          id: 'hot-3',
          name: 'Retreat, Conference & Group Bookings',
          filterCategory: 'Dining & Events',
          offeringType: 'subscription',
          tag: 'Group Stays',
          description: 'Coordinated room blocks, meeting space, and airport transfers for visiting teams and family celebrations.',
          sampleUsdPrice: 0,
          imagePath: loungeImg,
          imageAlt: 'Warm sunlit hospitality lounge and espresso bar seating',
          bullets: ['Dedicated group rate quotes', 'Private meeting & dining table setups', 'Optional airport pickup coordination'],
          keywords: /\b(conference|event|retreat|group|airport)\b/i,
        },
      ],
      galleryItems: [
        {
          title: 'Private Guest Suite Comfort',
          caption: 'Natural daylight interiors & calm minimalist finishes',
          imagePath: heroImg,
          imageAlt: 'Guest suite lounge chair and stone vanity',
        },
        {
          title: 'Morning Coffee & Guest Lounge',
          caption: 'Fresh espresso, pastries, and relaxed seating',
          imagePath: loungeImg,
          imageAlt: 'Bright cafe lounge inside hospitality space',
        },
        {
          title: 'Fresh Kitchen & Dining Service',
          caption: 'Balanced seasonal plates prepared daily',
          imagePath: diningImg,
          imageAlt: 'Plated grilled meal and chilled citrus drink',
        },
      ],
      diagnostics,
    };
  }

  if (categoryKey === 'taxi_transport') {
    const heroImg = checkAsset('/assets/industry/taxi_transport.jpg', '/assets/industry/consulting_office.jpg');
    return {
      categoryKey,
      categoryLabel: 'Taxi & Transport Service',
      isProductCatalogue: false,
      sectionTitle: `Ride & Transfer Services (${currencyCode})`,
      sectionSubtitle: `Service options for ${brand} (${loc}). Fares confirmed transparently by pickup zone.`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative taxi driver welcoming a passenger into a clean yellow-and-black sedan`,
      heroCaption: 'Door-to-door city rides, airport pickups & private hire',
      ctaPrimaryLabel: 'View Ride Services',
      fallbackLabel: 'Taxi & Fleet Placeholder — Upload your vehicle photo',
      illustrativePhotoNote: 'Illustrative sample transport photography shown for preview. Upload photos of your actual vehicles anytime.',
      catalogueItems: [
        {
          id: 'tx-1',
          name: 'On-Demand City & District Pickup',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'City Rides',
          description: `Dependable point-to-point pickups across ${loc} in clean, air-conditioned vehicles.`,
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Driver opening cab door for passenger on sunlit avenue',
          bullets: ['Clean AC sedans & vetted drivers', 'Upfront fare zone confirmation', `Direct pickup across ${loc}`],
          keywords: /\b(city|urban|ride|pickup|local)\b/i,
        },
        {
          id: 'tx-2',
          name: 'Airport Transfer & Meet-and-Greet',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'Most Popular',
          description: `Dedicated airport pickup & drop-off in ${loc} with flight-time coordination and luggage assistance.`,
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Professional taxi pickup with passenger luggage',
          featured: true,
          bullets: ['Arrival tracking & courteous waiting', 'Spacious luggage boot', 'Advance booking via WhatsApp or form'],
          keywords: /\b(airport|transfer|flight|luggage)\b/i,
        },
        {
          id: 'tx-3',
          name: 'Full-Day Private Hire & Corporate Trips',
          filterCategory: 'Charter & Fleet',
          offeringType: 'subscription',
          tag: 'Charter',
          description: `Reserve a dedicated ${brand} car and driver for business meetings, events, or multi-stop travel.`,
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Private hire executive transport sedan ready for departure',
          bullets: ['Flexible multi-stop schedule', 'Clear corporate trip receipts', 'Ideal for executives & visiting guests'],
          keywords: /\b(charter|day|corporate|private|hire|intercity)\b/i,
        },
      ],
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'beauty_wellness') {
    const heroImg = checkAsset('/assets/industry/beauty_wellness.jpg', '/assets/industry/consulting_office.jpg');
    const wantsBeautyStore = /\b(skincare\s+(?:store|shop|products?)|cosmetics\s+(?:store|shop)|sell\s+(?:skincare|beauty|hair)\s+products?)\b/i.test(combined);
    return {
      categoryKey,
      categoryLabel: 'Beauty & Wellness Studio',
      isProductCatalogue: wantsBeautyStore,
      sectionTitle: wantsBeautyStore
        ? `Beauty & Skincare Catalogue (${currencyCode})`
        : `Salon Treatments & Care Packages (${currencyCode})`,
      sectionSubtitle: `Curated care offerings for ${brand} (${loc}).`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative minimalist beauty and skincare studio vanity with amber bottles and folded towels`,
      heroCaption: 'Calm studio appointments & tailored personal care',
      ctaPrimaryLabel: wantsBeautyStore ? 'Browse Beauty Products' : 'View Treatment Packages',
      fallbackLabel: 'Beauty Studio Placeholder — Upload your salon photo',
      illustrativePhotoNote: 'Illustrative sample salon & skincare photography shown for preview. Upload your real studio or product photos anytime.',
      catalogueItems: [
        {
          id: 'bw-1',
          name: 'Signature Refresh & Styling Session',
          filterCategory: 'Treatments',
          offeringType: 'signature',
          tag: 'Express Care',
          description: `Focused hair styling, grooming, or facial refresh session in ${loc}.`,
          sampleUsdPrice: wantsBeautyStore ? 24 : 0,
          imagePath: heroImg,
          imageAlt: 'Natural skincare bottles and linen towels on travertine studio counter',
          bullets: ['Personal consultation before every session', 'Unhurried, clean studio setting', `Convenient booking in ${loc}`],
          keywords: /\b(refresh|express|facial|hair|cut|style)\b/i,
        },
        {
          id: 'bw-2',
          name: 'Complete Glow & Botanical Care Ritual',
          filterCategory: 'Treatments',
          offeringType: 'signature',
          tag: 'Most Popular',
          description: 'Full restorative treatment using gentle botanical oils and tailored aftercare guidance.',
          sampleUsdPrice: wantsBeautyStore ? 45 : 0,
          imagePath: heroImg,
          imageAlt: 'Botanical skincare oils and arched brass studio mirrors',
          featured: true,
          bullets: ['Restorative treatment + styling finish', 'Home maintenance guide included', 'Direct appointment confirmation'],
          keywords: /\b(glow|treatment|spa|botanical|skincare|facial)\b/i,
        },
        {
          id: 'bw-3',
          name: 'Monthly Care & Event Prep Package',
          filterCategory: 'VIP Packages',
          offeringType: 'subscription',
          tag: 'VIP Care',
          description: 'Priority weekend booking, bridal/event preparation, and recurring maintenance care.',
          sampleUsdPrice: wantsBeautyStore ? 85 : 0,
          imagePath: heroImg,
          imageAlt: 'Calm studio lounge chair and sunlit treatment corner',
          bullets: ['Priority weekend & morning slots', 'Flexible rescheduling policy', 'Tailored event prep timeline'],
          keywords: /\b(monthly|bridal|event|vip|package)\b/i,
        },
      ],
      galleryItems: [],
      diagnostics,
    };
  }

  if (categoryKey === 'auto_home_service') {
    const heroImg = checkAsset('/assets/industry/auto_home_service.jpg', '/assets/industry/consulting_office.jpg');
    return {
      categoryKey,
      categoryLabel: 'Auto & Mobile Service',
      isProductCatalogue: false,
      sectionTitle: `Service Packages & Care Tiers (${currencyCode})`,
      sectionSubtitle: `On-site service packages for ${brand} (${loc}).`,
      heroImagePath: heroImg,
      heroImageAlt: `Illustrative technician hand-washing an SUV inside a bright detailing bay`,
      heroCaption: 'Precision on-site care & transparent service tiers',
      ctaPrimaryLabel: 'View Service Packages',
      fallbackLabel: 'Service Bay Placeholder — Upload your work photo',
      illustrativePhotoNote: 'Illustrative sample service photography shown for preview. Upload real before-and-after photos of your work anytime.',
      catalogueItems: [
        {
          id: 'ah-1',
          name: 'Express Exterior Wash & Shine',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'Starter',
          description: `Mobile driveway wash, wheel care, tire dressing, and protective wax in ${loc}.`,
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Technician hand-washing dark SUV with foam and detailing cart',
          bullets: ['pH-neutral hand wash & microfiber dry', 'Deep wheel & tire satin dressing', 'Convenient on-site service'],
          keywords: /\b(wash|exterior|express|wax)\b/i,
        },
        {
          id: 'ah-2',
          name: 'Interior Deep Clean & Trim Care',
          filterCategory: 'Core Services',
          offeringType: 'signature',
          tag: 'Most Popular',
          description: 'Full cabin vacuum, mat scrub, crevice brush clean, interior glass, and UV trim conditioning.',
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Clean vehicle service bay with microfiber towels and care sprays',
          featured: true,
          bullets: ['Deep cabin & seat spot care', 'Streak-free interior glass finish', 'UV-safe trim protection'],
          keywords: /\b(interior|deep|clean|cabin|seat)\b/i,
        },
        {
          id: 'ah-3',
          name: 'Full Mobile Care Bundle',
          filterCategory: 'Ongoing Plans',
          offeringType: 'subscription',
          tag: 'Complete Bundle',
          description: 'Complete interior deep clean plus exterior wash, decon, and sealant at your home or office.',
          sampleUsdPrice: 0,
          imagePath: heroImg,
          imageAlt: 'Full-service vehicle detailing station',
          bullets: ['Complete inside-and-out care', 'Protective paint sealant finish', 'Delivered right at your address'],
          keywords: /\b(full|bundle|complete|monthly|detail)\b/i,
        },
      ],
      galleryItems: [],
      diagnostics,
    };
  }

  // Default: consulting_agency (clean service business without forcing a retail catalogue)
  const heroImg = checkAsset('/assets/industry/consulting_office.jpg', '/assets/industry/consulting_office.jpg');
  return {
    categoryKey: 'consulting_agency',
    categoryLabel: businessType || 'Professional Services & Advisory',
    isProductCatalogue: false,
    sectionTitle: `Service Scopes & Client Packages (${currencyCode})`,
    sectionSubtitle: `Structured service offerings for ${brand} (${loc}).`,
    heroImagePath: heroImg,
    heroImageAlt: `Illustrative strategy and advisory team collaborating around a modern office table`,
    heroCaption: 'Focused strategy, clear milestones & dedicated delivery',
    ctaPrimaryLabel: 'View Service Scopes',
    fallbackLabel: 'Workspace Placeholder — Upload your team or project photo',
    illustrativePhotoNote: 'Illustrative sample workspace photography shown for preview. Upload your real team or studio photos anytime.',
    catalogueItems: [
      {
        id: 'cs-1',
        name: 'Starter Discovery & Audit Package',
        filterCategory: 'Core Services',
        offeringType: 'signature',
        tag: 'Starter',
        description: `Focused initial assessment and actionable roadmap tailored for clients in ${loc}.`,
        sampleUsdPrice: 0,
        imagePath: heroImg,
        imageAlt: 'Team consulting session with laptops and project notes',
        bullets: ['Clear initial scope & deliverables', `Tailored for ${loc}`, 'Direct consultation call included'],
        keywords: /\b(starter|audit|discovery|assessment)\b/i,
      },
      {
        id: 'cs-2',
        name: 'Core Execution & Implementation',
        filterCategory: 'Core Services',
        offeringType: 'signature',
        tag: 'Most Popular',
        description: 'End-to-end delivery with structured weekly milestones and hands-on client reviews.',
        sampleUsdPrice: 0,
        imagePath: heroImg,
        imageAlt: 'Collaborative strategy table in sunlit conference room',
        featured: true,
        bullets: ['Dedicated lead specialist', 'Transparent milestone checkpoints', 'Priority client turnaround'],
        keywords: /\b(core|execution|implementation|project|growth)\b/i,
      },
      {
        id: 'cs-3',
        name: 'Ongoing Advisory & Support Retainer',
        filterCategory: 'Ongoing Plans',
        offeringType: 'subscription',
        tag: 'Retainer',
        description: `Monthly advisory check-ins, optimization, and priority support for returning clients in ${loc}.`,
        sampleUsdPrice: 0,
        imagePath: heroImg,
        imageAlt: 'Client advisory meeting in glass office room',
        bullets: ['Scheduled monthly review sessions', 'Continuous performance tuning', 'Flexible scope confirmed upfront'],
        keywords: /\b(monthly|retainer|advisory|support|ongoing)\b/i,
      },
    ],
    galleryItems: [],
    diagnostics,
  };
}

export function matchOfferingImagePath(
  offeringName: string,
  bundle: BusinessVisualCatalogueBundle,
  index: number
): { imagePath: string; imageAlt: string } {
  const nameLower = String(offeringName || '').toLowerCase();
  const matched = bundle.catalogueItems.find((item) => item.keywords.test(nameLower));
  if (matched) {
    return { imagePath: matched.imagePath, imageAlt: matched.imageAlt };
  }
  const cycled = bundle.catalogueItems[index % Math.max(1, bundle.catalogueItems.length)];
  if (cycled) {
    return { imagePath: cycled.imagePath, imageAlt: cycled.imageAlt };
  }
  return { imagePath: bundle.heroImagePath, imageAlt: bundle.heroImageAlt };
}
