/**
 * Minimalist Carry-On Packing & Weight Optimizer — Pure Constraint Model
 * Zero dependencies, UMD-compatible (browser globals + Node.js tests).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PackingModel = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CUBIC_IN_TO_LITERS = 0.016387064;
  const GRAMS_PER_LB = 453.59237;
  const GRAMS_PER_KG = 1000;

  const BAG_PRESETS = {
    strict_22x14x7: {
      name: 'Strict Carry-On (22" × 14" × 7")',
      lengthIn: 22,
      widthIn: 14,
      heightIn: 7,
      maxWeightKg: 7.0,
      tareWeightKg: 1.4
    },
    us_standard: {
      name: 'US / Major Intl (22" × 14" × 9")',
      lengthIn: 22,
      widthIn: 14,
      heightIn: 9,
      maxWeightKg: 10.0,
      tareWeightKg: 2.1
    },
    eu_budget: {
      name: 'EU / Budget (21.6" × 15.7" × 7.8")',
      lengthIn: 21.6,
      widthIn: 15.7,
      heightIn: 7.8,
      maxWeightKg: 8.0,
      tareWeightKg: 1.6
    },
    underseat: {
      name: 'Underseat Personal (18" × 14" × 8")',
      lengthIn: 18,
      widthIn: 14,
      heightIn: 8,
      maxWeightKg: 5.0,
      tareWeightKg: 0.9
    }
  };

  const CATEGORIES = [
    { id: 'clothing',  label: 'Clothing & Layering', color: '#1d4b3f' },
    { id: 'footwear',  label: 'Footwear',            color: '#2f806d' },
    { id: 'tech',      label: 'Tech & Power',        color: '#d4881c' },
    { id: 'toiletries',label: 'Toiletries & Meds',   color: '#e9684a' },
    { id: 'edc',       label: 'Documents & EDC',     color: '#6f7d78' }
  ];

  // Preset gear modules (weight in grams, volume in liters, layerTag for weather checklist)
  const GEAR_CATALOG = [
    { id: 'merino-tee',     name: 'Merino T-Shirt',           category: 'clothing',   weightG: 155, volumeL: 0.6, layerTag: 'base' },
    { id: 'button-shirt',   name: 'Wrinkle-Free Shirt',       category: 'clothing',   weightG: 210, volumeL: 0.8, layerTag: 'base' },
    { id: 'travel-pants',   name: 'Stretch Travel Chinos',    category: 'clothing',   weightG: 360, volumeL: 1.4, layerTag: 'bottom' },
    { id: 'shorts',         name: 'Hybrid Shorts',            category: 'clothing',   weightG: 210, volumeL: 0.8, layerTag: 'bottom' },
    { id: 'merino-hoodie',  name: 'Merino Mid-Layer Sweater', category: 'clothing',   weightG: 340, volumeL: 1.8, layerTag: 'mid' },
    { id: 'down-puffer',    name: 'Packable Down Jacket',     category: 'clothing',   weightG: 290, volumeL: 2.2, layerTag: 'insulation' },
    { id: 'rain-shell',     name: 'Ultralight Rain Shell',    category: 'clothing',   weightG: 245, volumeL: 1.1, layerTag: 'shell' },
    { id: 'underwear',      name: 'Quick-Dry Underwear',      category: 'clothing',   weightG: 55,  volumeL: 0.2, layerTag: 'base' },
    { id: 'merino-socks',   name: 'Merino Crew Socks',        category: 'clothing',   weightG: 65,  volumeL: 0.25,layerTag: 'base' },
    { id: 'sleepwear',      name: 'Lightweight Sleep Kit',    category: 'clothing',   weightG: 190, volumeL: 0.7, layerTag: 'base' },
    { id: 'thermal-base',   name: 'Thermal Base Leggings',    category: 'clothing',   weightG: 175, volumeL: 0.7, layerTag: 'thermal' },

    { id: 'trail-sneakers', name: 'Versatile Walking Shoes',  category: 'footwear',   weightG: 620, volumeL: 4.2, layerTag: 'shoes' },
    { id: 'pack-sandals',   name: 'Flat Packable Sandals',    category: 'footwear',   weightG: 260, volumeL: 1.3, layerTag: 'shoes' },

    { id: 'laptop-14',      name: '14" Ultrabook + Sleeve',   category: 'tech',       weightG: 1380,volumeL: 2.4, layerTag: 'tech' },
    { id: 'gan-charger',    name: '65W GaN + World Adapter',  category: 'tech',       weightG: 215, volumeL: 0.45,layerTag: 'power' },
    { id: 'power-bank',     name: '10,000mAh Power Bank',     category: 'tech',       weightG: 195, volumeL: 0.35,layerTag: 'power' },
    { id: 'earbuds',        name: 'ANC Earbuds + Cables',     category: 'tech',       weightG: 140, volumeL: 0.4, layerTag: 'tech' },

    { id: 'tsa-liquids',    name: 'TSA 3-1-1 Liquids Pouch',  category: 'toiletries', weightG: 340, volumeL: 1.0, layerTag: 'liquids' },
    { id: 'dopp-dry',       name: 'Dry Dopp & First-Aid Kit', category: 'toiletries', weightG: 260, volumeL: 1.1, layerTag: 'hygiene' },
    { id: 'laundry-kit',    name: 'Sink-Wash Sheets + Line',  category: 'toiletries', weightG: 85,  volumeL: 0.3, layerTag: 'laundry' },

    { id: 'passport-pouch', name: 'Passport, Cards & Pen',    category: 'edc',        weightG: 130, volumeL: 0.3, layerTag: 'docs' },
    { id: 'daypack',        name: 'Packable 16L Daypack',     category: 'edc',        weightG: 185, volumeL: 0.7, layerTag: 'edc' },

    { id: 'womens-tee', name: 'Women’s Quick-Dry T-Shirt', category: 'clothing', fit: 'women', weightG: 120, volumeL: 0.45, layerTag: 'base' },
    { id: 'womens-blouse', name: 'Women’s Travel Blouse', category: 'clothing', fit: 'women', weightG: 145, volumeL: 0.55, layerTag: 'base' },
    { id: 'womens-cardigan', name: 'Women’s Merino Cardigan', category: 'clothing', fit: 'women', weightG: 275, volumeL: 1.3, layerTag: 'mid' },
    { id: 'womens-leggings', name: 'Women’s Travel Leggings', category: 'clothing', fit: 'women', weightG: 230, volumeL: 0.8 },
    { id: 'travel-dress', name: 'Packable Travel Dress', category: 'clothing', fit: 'women', weightG: 240, volumeL: 0.95 },
    { id: 'travel-skirt', name: 'Travel Skirt', category: 'clothing', fit: 'women', weightG: 175, volumeL: 0.65 },
    { id: 'womens-briefs', name: 'Women’s Quick-Dry Briefs', category: 'clothing', fit: 'women', weightG: 28, volumeL: 0.12 },
    { id: 'travel-bra', name: 'Wireless Travel Bra', category: 'clothing', fit: 'women', weightG: 65, volumeL: 0.35 },
    { id: 'sports-bra', name: 'Sports Bra', category: 'clothing', fit: 'women', weightG: 105, volumeL: 0.45 },
    { id: 'one-piece-swimsuit', name: 'One-Piece Swimsuit', category: 'clothing', fit: 'women', weightG: 150, volumeL: 0.5 },
    { id: 'ballet-flats', name: 'Packable Ballet Flats', category: 'footwear', fit: 'women', weightG: 280, volumeL: 1.4 },

    { id: 'mens-tee', name: 'Men’s Quick-Dry T-Shirt', category: 'clothing', fit: 'men', weightG: 155, volumeL: 0.6, layerTag: 'base' },
    { id: 'mens-polo', name: 'Men’s Quick-Dry Polo', category: 'clothing', fit: 'men', weightG: 190, volumeL: 0.75, layerTag: 'base' },
    { id: 'mens-dress-shirt', name: 'Men’s Non-Iron Dress Shirt', category: 'clothing', fit: 'men', weightG: 245, volumeL: 0.9, layerTag: 'base' },
    { id: 'mens-blazer', name: 'Men’s Unstructured Blazer', category: 'clothing', fit: 'men', weightG: 470, volumeL: 2.6 },
    { id: 'mens-trousers', name: 'Men’s Dress Trousers', category: 'clothing', fit: 'men', weightG: 340, volumeL: 1.35 },
    { id: 'mens-boxers', name: 'Men’s Quick-Dry Boxer Briefs', category: 'clothing', fit: 'men', weightG: 58, volumeL: 0.23 },
    { id: 'swim-trunks', name: 'Quick-Dry Swim Trunks', category: 'clothing', fit: 'men', weightG: 165, volumeL: 0.6 },
    { id: 'travel-tie', name: 'Travel Tie', category: 'clothing', fit: 'men', weightG: 45, volumeL: 0.15 },
    { id: 'mens-loafers', name: 'Men’s Lightweight Loafers', category: 'footwear', fit: 'men', weightG: 560, volumeL: 3.3 },

    { id: 'linen-shirt', name: 'Linen Button-Up', category: 'clothing', weightG: 185, volumeL: 0.75, layerTag: 'base' },
    { id: 'fleece', name: 'Lightweight Fleece', category: 'clothing', weightG: 310, volumeL: 1.65, layerTag: 'mid' },
    { id: 'thermal-top', name: 'Long-Sleeve Thermal Top', category: 'clothing', weightG: 200, volumeL: 0.75, layerTag: 'thermal' },
    { id: 'hiking-pants', name: 'Convertible Hiking Pants', category: 'clothing', weightG: 330, volumeL: 1.3 },
    { id: 'running-shorts', name: 'Running Shorts', category: 'clothing', weightG: 125, volumeL: 0.42 },
    { id: 'compression-socks', name: 'Compression Socks', category: 'clothing', weightG: 55, volumeL: 0.22 },
    { id: 'sun-hat', name: 'Packable Sun Hat', category: 'clothing', weightG: 80, volumeL: 0.4 },
    { id: 'beanie', name: 'Merino Beanie', category: 'clothing', weightG: 65, volumeL: 0.25 },
    { id: 'gloves', name: 'Liner Gloves', category: 'clothing', weightG: 45, volumeL: 0.2 },
    { id: 'running-shoes', name: 'Running Shoes', category: 'footwear', weightG: 520, volumeL: 3.5 },
    { id: 'hiking-boots', name: 'Lightweight Hiking Boots', category: 'footwear', weightG: 890, volumeL: 5.6 },
    { id: 'flip-flops', name: 'Shower Flip-Flops', category: 'footwear', weightG: 195, volumeL: 0.95 },
    { id: 'usb-c-cable', name: 'USB-C Charging Cable', category: 'tech', weightG: 35, volumeL: 0.08 },
    { id: 'travel-adapter', name: 'Universal Travel Adapter', category: 'tech', weightG: 130, volumeL: 0.28, layerTag: 'power' },
    { id: 'e-reader', name: 'E-Reader + Cover', category: 'tech', weightG: 245, volumeL: 0.45 },
    { id: 'tablet', name: 'Tablet + Cover', category: 'tech', weightG: 590, volumeL: 0.9 },
    { id: 'camera', name: 'Compact Camera', category: 'tech', weightG: 330, volumeL: 0.65 },
    { id: 'headphones', name: 'Over-Ear Headphones + Case', category: 'tech', weightG: 390, volumeL: 1.45 },
    { id: 'toothbrush-kit', name: 'Travel Toothbrush & Toothpaste', category: 'toiletries', weightG: 65, volumeL: 0.15 },
    { id: 'solid-shampoo', name: 'Solid Shampoo + Tin', category: 'toiletries', weightG: 75, volumeL: 0.13 },
    { id: 'deodorant', name: 'Travel Deodorant Stick', category: 'toiletries', weightG: 55, volumeL: 0.1 },
    { id: 'sunscreen', name: 'Travel Sunscreen (50 mL)', category: 'toiletries', weightG: 65, volumeL: 0.08 },
    { id: 'contact-lens-kit', name: 'Contact Lens Case + Solution', category: 'toiletries', weightG: 85, volumeL: 0.18 },
    { id: 'hairbrush', name: 'Folding Hairbrush', category: 'toiletries', weightG: 45, volumeL: 0.13 },
    { id: 'travel-makeup', name: 'Travel Makeup Kit', category: 'toiletries', weightG: 150, volumeL: 0.45 },
    { id: 'beard-trimmer', name: 'Compact Beard Trimmer', category: 'toiletries', weightG: 165, volumeL: 0.4 },
    { id: 'razor', name: 'Cartridge Razor + Cover', category: 'toiletries', weightG: 35, volumeL: 0.1 },
    { id: 'menstrual-cup', name: 'Menstrual Cup + Pouch', category: 'toiletries', weightG: 25, volumeL: 0.08 },
    { id: 'period-supplies', name: 'Pads or Tampons (Travel Pack)', category: 'toiletries', weightG: 70, volumeL: 0.35 },
    { id: 'pill-organizer', name: 'Weekly Pill Organizer', category: 'toiletries', weightG: 50, volumeL: 0.16 },
    { id: 'packing-cubes', name: 'Lightweight Packing Cubes (Empty Set)', category: 'edc', weightG: 120, volumeL: 0.35 },
    { id: 'sunglasses', name: 'Sunglasses + Case', category: 'edc', weightG: 75, volumeL: 0.24 },
    { id: 'sleep-mask', name: 'Sleep Mask + Earplugs', category: 'edc', weightG: 35, volumeL: 0.14 },
    { id: 'travel-towel', name: 'Microfiber Travel Towel', category: 'edc', weightG: 155, volumeL: 0.6 },
    { id: 'water-bottle', name: 'Collapsible Water Bottle (Empty)', category: 'edc', weightG: 65, volumeL: 0.25 },
    { id: 'umbrella', name: 'Compact Umbrella', category: 'edc', weightG: 245, volumeL: 0.55 },
    { id: 'crossbody', name: 'Packable Crossbody Bag', category: 'edc', weightG: 140, volumeL: 0.45 }
  ];

  // Weather / climate layering requirements
  const CLIMATE_CHECKLISTS = {
    temperate: {
      label: 'Temperate / 4-Season',
      requirements: [
        { id: 'base',    label: 'Breathable Base Tops (3+)',    tag: 'base',    minQty: 3, suggestId: 'merino-tee' },
        { id: 'mid',     label: 'Mid-Layer Sweater / Fleece',   tag: 'mid',     minQty: 1, suggestId: 'merino-hoodie' },
        { id: 'shell',   label: 'Packable Rain Shell',          tag: 'shell',   minQty: 1, suggestId: 'rain-shell' },
        { id: 'power',   label: 'Universal Power / Adapter',    tag: 'power',   minQty: 1, suggestId: 'gan-charger' },
        { id: 'liquids', label: 'TSA 3-1-1 Liquids Compliant',  tag: 'liquids', minQty: 1, suggestId: 'tsa-liquids' },
        { id: 'docs',    label: 'Passport & Travel Docs',       tag: 'docs',    minQty: 1, suggestId: 'passport-pouch' }
      ]
    },
    cold: {
      label: 'Cold / Alpine Winter',
      requirements: [
        { id: 'base',       label: 'Merino Base Tops (3+)',      tag: 'base',       minQty: 3, suggestId: 'merino-tee' },
        { id: 'thermal',    label: 'Thermal Base Layer',         tag: 'thermal',    minQty: 1, suggestId: 'thermal-base' },
        { id: 'mid',        label: 'Insulating Mid-Layer',       tag: 'mid',        minQty: 1, suggestId: 'merino-hoodie' },
        { id: 'insulation', label: 'Packable Down Puffer',       tag: 'insulation', minQty: 1, suggestId: 'down-puffer' },
        { id: 'shell',      label: 'Wind/Waterproof Outer Shell',tag: 'shell',      minQty: 1, suggestId: 'rain-shell' },
        { id: 'power',      label: 'Universal Power / Adapter',  tag: 'power',      minQty: 1, suggestId: 'gan-charger' }
      ]
    },
    tropical: {
      label: 'Tropical / Humid & Rain',
      requirements: [
        { id: 'base',    label: 'Quick-Dry / Merino Tops (4+)', tag: 'base',    minQty: 4, suggestId: 'merino-tee' },
        { id: 'shell',   label: 'Ultralight Rain Shell',        tag: 'shell',   minQty: 1, suggestId: 'rain-shell' },
        { id: 'laundry', label: 'Sink-Wash Laundry Kit',        tag: 'laundry', minQty: 1, suggestId: 'laundry-kit' },
        { id: 'power',   label: 'Universal Power / Adapter',    tag: 'power',   minQty: 1, suggestId: 'gan-charger' },
        { id: 'liquids', label: 'TSA 3-1-1 Liquids Compliant',  tag: 'liquids', minQty: 1, suggestId: 'tsa-liquids' },
        { id: 'docs',    label: 'Passport & Travel Docs',       tag: 'docs',    minQty: 1, suggestId: 'passport-pouch' }
      ]
    }
  };

  // Two-week international default packing list (quantities)
  const TRIP_TEMPLATES = {
    two_week_intl: {
      label: '2-Week International',
      climate: 'temperate',
      tripDays: 14,
      packed: {
        'merino-tee': 4,
        'button-shirt': 1,
        'travel-pants': 2,
        'merino-hoodie': 1,
        'rain-shell': 1,
        'underwear': 5,
        'merino-socks': 4,
        'sleepwear': 1,
        'gan-charger': 1,
        'power-bank': 1,
        'earbuds': 1,
        'tsa-liquids': 1,
        'dopp-dry': 1,
        'laundry-kit': 1,
        'passport-pouch': 1,
        'daypack': 1
      }
    },
    business_sprint: {
      label: '4-Day Business Sprint',
      climate: 'temperate',
      tripDays: 4,
      packed: {
        'merino-tee': 2,
        'button-shirt': 2,
        'travel-pants': 2,
        'merino-hoodie': 1,
        'underwear': 4,
        'merino-socks': 4,
        'laptop-14': 1,
        'gan-charger': 1,
        'earbuds': 1,
        'tsa-liquids': 1,
        'dopp-dry': 1,
        'passport-pouch': 1
      }
    },
    cold_alpine: {
      label: '2-Week Cold / Alpine',
      climate: 'cold',
      tripDays: 14,
      packed: {
        'merino-tee': 4,
        'travel-pants': 2,
        'thermal-base': 1,
        'merino-hoodie': 1,
        'down-puffer': 1,
        'rain-shell': 1,
        'underwear': 5,
        'merino-socks': 5,
        'gan-charger': 1,
        'power-bank': 1,
        'tsa-liquids': 1,
        'dopp-dry': 1,
        'laundry-kit': 1,
        'passport-pouch': 1
      }
    }
  };

  /**
   * Compute internal carry-on bag volume in liters from dimensions (inches).
   * Applies a 0.92 structural packing efficiency factor for rounded corners/zippers.
   */
  function computeBagCapacityLiters(lengthIn, widthIn, heightIn) {
    const rawLiters = Math.max(0, lengthIn) * Math.max(0, widthIn) * Math.max(0, heightIn) * CUBIC_IN_TO_LITERS;
    return rawLiters * 0.92;
  }

  /**
   * Evaluate full packing state: weights, volume utilization, category breakdown,
   * and weather-layering checklist status.
   */
  function evaluatePack(state) {
    const bag = state.bag;
    const capacityL = computeBagCapacityLiters(bag.lengthIn, bag.widthIn, bag.heightIn);
    const maxWeightG = bag.maxWeightKg * GRAMS_PER_KG;
    const tareWeightG = bag.tareWeightKg * GRAMS_PER_KG;

    // Build lookup of catalog + custom items
    const itemMap = new Map();
    GEAR_CATALOG.forEach((item) => itemMap.set(item.id, item));
    (state.customItems || []).forEach((item) => itemMap.set(item.id, item));

    let gearWeightG = 0;
    let gearVolumeL = 0;
    let totalPieces = 0;
    let moduleCount = 0;

    const categoryTotals = {};
    CATEGORIES.forEach((c) => {
      categoryTotals[c.id] = { id: c.id, label: c.label, color: c.color, weightG: 0, volumeL: 0, pieces: 0 };
    });

    const tagCounts = {};
    const packedDetails = [];

    Object.entries(state.packed || {}).forEach(([id, qty]) => {
      if (!qty || qty <= 0) return;
      const item = itemMap.get(id);
      if (!item) return;

      const w = item.weightG * qty;
      const v = item.volumeL * qty;
      gearWeightG += w;
      gearVolumeL += v;
      totalPieces += qty;
      moduleCount += 1;

      if (categoryTotals[item.category]) {
        categoryTotals[item.category].weightG += w;
        categoryTotals[item.category].volumeL += v;
        categoryTotals[item.category].pieces += qty;
      }

      if (item.layerTag) {
        tagCounts[item.layerTag] = (tagCounts[item.layerTag] || 0) + qty;
      }

      packedDetails.push({
        ...item,
        qty,
        totalWeightG: w,
        totalVolumeL: v
      });
    });

    const totalWeightG = tareWeightG + gearWeightG;
    const weightMarginG = maxWeightG - totalWeightG;
    const weightUtilPct = maxWeightG > 0 ? (totalWeightG / maxWeightG) * 100 : 0;
    const volumeMarginL = capacityL - gearVolumeL;
    const volumeUtilPct = capacityL > 0 ? (gearVolumeL / capacityL) * 100 : 0;

    const checklistDef = CLIMATE_CHECKLISTS[state.climate] || CLIMATE_CHECKLISTS.temperate;
    const checklist = checklistDef.requirements.map((req) => {
      const count = tagCounts[req.tag] || 0;
      return {
        ...req,
        currentQty: count,
        satisfied: count >= req.minQty
      };
    });

    const isOverweight = weightMarginG < 0;
    const isOvervolume = volumeMarginL < 0;

    return {
      capacityL,
      maxWeightG,
      tareWeightG,
      gearWeightG,
      totalWeightG,
      weightMarginG,
      weightUtilPct,
      gearVolumeL,
      volumeMarginL,
      volumeUtilPct,
      totalPieces,
      moduleCount,
      isOverweight,
      isOvervolume,
      isCompliant: !isOverweight && !isOvervolume,
      categoryTotals: Object.values(categoryTotals),
      packedDetails,
      checklist,
      checklistPassed: checklist.filter((c) => c.satisfied).length,
      checklistTotal: checklist.length
    };
  }

  function kgToLbs(kg) {
    return (kg * GRAMS_PER_KG) / GRAMS_PER_LB;
  }

  // Partition the suitcase into rectangles whose areas match each module's liters.
  // When over capacity, use the total packed volume so every module remains visible.
  function layoutSuitcase(packedDetails, capacityL, aspectRatio = 1.8) {
    const items = packedDetails
      .filter((item) => item.totalVolumeL > 0)
      .sort((a, b) => b.totalVolumeL - a.totalVolumeL);
    const total = items.reduce((sum, item) => sum + item.totalVolumeL, 0);
    if (total === 0) return [];

    const tiles = [];
    const fill = total / Math.max(total, capacityL);

    function partition(start, end, liters, x, y, width, height) {
      if (end - start === 1) {
        tiles.push({ item: items[start], x, y, width, height });
        return;
      }

      let split = start + 1;
      let firstLiters = items[start].totalVolumeL;
      while (split < end - 1) {
        const nextLiters = firstLiters + items[split].totalVolumeL;
        if (Math.abs(liters / 2 - nextLiters) >= Math.abs(liters / 2 - firstLiters)) break;
        firstLiters = nextLiters;
        split += 1;
      }

      const share = firstLiters / liters;
      const restLiters = liters - firstLiters;
      if (width * aspectRatio >= height) {
        const firstWidth = width * share;
        partition(start, split, firstLiters, x, y, firstWidth, height);
        partition(split, end, restLiters, x + firstWidth, y, width - firstWidth, height);
      } else {
        const firstHeight = height * share;
        partition(start, split, firstLiters, x, y, width, firstHeight);
        partition(split, end, restLiters, x, y + firstHeight, width, height - firstHeight);
      }
    }

    partition(0, items.length, total, 0, 0, fill, 1);
    return tiles;
  }

  function gramsToLbs(g) {
    return g / GRAMS_PER_LB;
  }

  return {
    CUBIC_IN_TO_LITERS,
    GRAMS_PER_LB,
    GRAMS_PER_KG,
    BAG_PRESETS,
    CATEGORIES,
    GEAR_CATALOG,
    CLIMATE_CHECKLISTS,
    TRIP_TEMPLATES,
    computeBagCapacityLiters,
    evaluatePack,
    layoutSuitcase,
    kgToLbs,
    gramsToLbs
  };
});
