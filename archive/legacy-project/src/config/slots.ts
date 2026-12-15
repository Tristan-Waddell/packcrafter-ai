import { SlotDefinition, SlotConfig } from '../types';

export const slotDefinitions: SlotDefinition[] = [
  {
    id: 'qol',
    name: 'Quality of Life',
    required: false,
    keywords: ['qol', 'quality of life', 'convenience', 'utility', 'tweaks', 'improvement', 'enhancement', 'better', 'improved'],
    description: 'General quality of life improvements',
    maxPicks: 8,
  },
  {
    id: 'theme_core_content',
    name: 'Theme Core Content',
    required: true,
    keywords: [], // Populated dynamically based on theme
    description: 'Main content mods matching the theme',
    maxPicks: 25,
  },
  {
    id: 'structures_dungeons',
    name: 'Structures & Dungeons',
    required: false,
    keywords: ['structure', 'dungeon', 'castle', 'ruins', 'tower', 'generation', 'worldgen', 'ruin', 'temple', 'stronghold', 'underground'],
    description: 'World structures and dungeon content',
    maxPicks: 8,
  },
  {
    id: 'mobs_bosses',
    name: 'Mobs & Bosses',
    required: false,
    keywords: ['mob', 'creature', 'monster', 'boss', 'entity', 'animal', 'hostile', 'passive', 'wildlife', 'enemy'],
    description: 'New mobs, creatures, and boss fights',
    maxPicks: 8,
  },
  {
    id: 'storage',
    name: 'Storage',
    required: false,
    keywords: ['storage', 'chest', 'inventory', 'backpack', 'container', 'sorting', 'drawer', 'crate', 'barrel'],
    description: 'Storage and inventory management',
    maxPicks: 5,
  },
  {
    id: 'building_decor',
    name: 'Building & Decoration',
    required: false,
    keywords: ['building', 'decoration', 'furniture', 'blocks', 'aesthetic', 'decor', 'chisel', 'creative', 'design'],
    description: 'Building blocks and decoration',
    maxPicks: 8,
  },
  {
    id: 'farming_food',
    name: 'Farming & Food',
    required: false,
    keywords: ['farm', 'food', 'crop', 'cooking', 'agriculture', 'harvest', 'plant', 'garden', 'cuisine', 'brewery'],
    description: 'Farming, crops, and food systems',
    maxPicks: 6,
  },
  {
    id: 'progression_skills',
    name: 'Progression & Skills',
    required: false,
    keywords: ['skill', 'level', 'progression', 'rpg', 'ability', 'talent', 'class', 'experience', 'unlock'],
    description: 'Character progression and skill systems',
    maxPicks: 4,
  },
  {
    id: 'transport',
    name: 'Transport & Movement',
    required: false,
    keywords: ['transport', 'vehicle', 'train', 'boat', 'car', 'flight', 'teleport', 'movement', 'travel', 'airship'],
    description: 'Transportation and movement systems',
    maxPicks: 4,
  },
  {
    id: 'worldgen',
    name: 'World Generation',
    required: false,
    keywords: ['worldgen', 'biome', 'terrain', 'dimension', 'cave', 'mountain', 'ocean', 'nether', 'end', 'overworld'],
    description: 'World generation and biome mods',
    maxPicks: 6,
  },
  {
    id: 'combat',
    name: 'Combat & Weapons',
    required: false,
    keywords: ['combat', 'weapon', 'sword', 'bow', 'armor', 'shield', 'attack', 'fight', 'battle', 'damage'],
    description: 'Combat mechanics and weapons',
    maxPicks: 5,
  },
];

export const slotConfig: SlotConfig = {
  slots: slotDefinitions,
};

export function getSlotById(id: string): SlotDefinition | undefined {
  return slotDefinitions.find((slot) => slot.id === id);
}

export function getRequiredSlots(): SlotDefinition[] {
  return slotDefinitions.filter((slot) => slot.required);
}

export function getOptionalSlots(): SlotDefinition[] {
  return slotDefinitions.filter((slot) => !slot.required);
}

export function getAllSlotKeywords(): string[] {
  const keywords = new Set<string>();
  for (const slot of slotDefinitions) {
    for (const keyword of slot.keywords) {
      keywords.add(keyword);
    }
  }
  return Array.from(keywords);
}

export function matchSlotByKeywords(categories: string[], description: string): string[] {
  const text = [...categories, description].join(' ').toLowerCase();
  const matchedSlots: string[] = [];

  for (const slot of slotDefinitions) {
    for (const keyword of slot.keywords) {
      if (text.includes(keyword.toLowerCase())) {
        matchedSlots.push(slot.id);
        break;
      }
    }
  }

  return matchedSlots;
}

// Get slot keywords dynamically enhanced for a theme
export function getEnhancedSlotKeywords(theme: string): Map<string, string[]> {
  const themeWords = theme.toLowerCase().split(/\s+/);
  const enhanced = new Map<string, string[]>();

  for (const slot of slotDefinitions) {
    const keywords = [...slot.keywords];

    // Add theme words to theme_core_content slot
    if (slot.id === 'theme_core_content') {
      keywords.push(...themeWords.filter((w) => w.length >= 4));
    }

    enhanced.set(slot.id, keywords);
  }

  return enhanced;
}
