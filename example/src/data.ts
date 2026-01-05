/**
 * Product Data for Competitor Selection Demo
 */

export interface Product {
  id: string;
  title: string;
  category: string;
  price: number;
  rating: number;
  reviewCount: number;
  brand: string;
  attributes: Record<string, string>;
}

/**
 * Source product - Laptop Stand
 */
export const sourceProduct: Product = {
  id: 'PROD_001',
  title: 'Premium Aluminum Laptop Stand - Adjustable Height',
  category: 'Electronics > Computer Accessories > Laptop Stands',
  price: 49.99,
  rating: 4.5,
  reviewCount: 1250,
  brand: 'TechDesk Pro',
  attributes: {
    material: 'Aluminum',
    adjustable: 'yes',
    maxWeight: '20 lbs',
    color: 'Silver',
  },
};

/**
 * Product catalog for search results
 * Includes a mix of relevant laptop stands, irrelevant products, and edge cases
 */
export const productCatalog: Product[] = [
  // Good matches - laptop stands
  {
    id: 'COMP_001',
    title: 'Ergonomic Laptop Stand with Cooling Fans',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 45.99,
    rating: 4.6,
    reviewCount: 890,
    brand: 'CoolTech',
    attributes: { material: 'Aluminum', adjustable: 'yes', cooling: 'yes' },
  },
  {
    id: 'COMP_002',
    title: 'Portable Folding Laptop Stand - Aluminum',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 35.99,
    rating: 4.3,
    reviewCount: 2100,
    brand: 'FlexiDesk',
    attributes: { material: 'Aluminum', foldable: 'yes', portable: 'yes' },
  },
  {
    id: 'COMP_003',
    title: 'Wooden Laptop Stand - Bamboo Design',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 55.00,
    rating: 4.7,
    reviewCount: 560,
    brand: 'EcoDesk',
    attributes: { material: 'Bamboo', sustainable: 'yes' },
  },

  // Decent matches - similar category
  {
    id: 'COMP_004',
    title: 'Monitor Stand with USB Hub',
    category: 'Electronics > Computer Accessories > Monitor Stands',
    price: 65.00,
    rating: 4.4,
    reviewCount: 780,
    brand: 'TechDesk Pro',
    attributes: { material: 'Steel', usbPorts: '4' },
  },
  {
    id: 'COMP_005',
    title: 'Adjustable Laptop Desk - Bed Tray',
    category: 'Electronics > Computer Accessories > Laptop Desks',
    price: 42.00,
    rating: 4.1,
    reviewCount: 1500,
    brand: 'ComfortWork',
    attributes: { foldable: 'yes', bedTray: 'yes' },
  },

  // Price outliers - too expensive
  {
    id: 'COMP_006',
    title: 'Motorized Sit-Stand Laptop Station',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 299.99,
    rating: 4.8,
    reviewCount: 150,
    brand: 'PremiumDesk',
    attributes: { motorized: 'yes', sitStand: 'yes' },
  },
  {
    id: 'COMP_007',
    title: 'Professional Laptop Stand with Dock',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 189.00,
    rating: 4.6,
    reviewCount: 320,
    brand: 'WorkStation Pro',
    attributes: { dock: 'yes', thunderbolt: 'yes' },
  },

  // Price outliers - too cheap
  {
    id: 'COMP_008',
    title: 'Basic Plastic Laptop Stand',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 9.99,
    rating: 3.2,
    reviewCount: 4500,
    brand: 'ValueDesk',
    attributes: { material: 'Plastic' },
  },

  // Low rating
  {
    id: 'COMP_009',
    title: 'Metal Laptop Stand - Budget Option',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 28.00,
    rating: 2.9,
    reviewCount: 890,
    brand: 'BudgetTech',
    attributes: { material: 'Metal' },
  },

  // INTENTIONAL BAD MATCH - Phone Case (for demonstrating debugging)
  {
    id: 'COMP_010',
    title: 'Premium Aluminum Phone Stand Case',
    category: 'Electronics > Phone Accessories > Cases',
    price: 39.99,
    rating: 4.5,
    reviewCount: 2300,
    brand: 'PhoneShield',
    attributes: { material: 'Aluminum', standFunction: 'yes' },
  },

  // More laptop stands
  {
    id: 'COMP_011',
    title: 'Ventilated Laptop Stand - Mesh Design',
    category: 'Electronics > Computer Accessories > Laptop Stands',
    price: 38.50,
    rating: 4.4,
    reviewCount: 670,
    brand: 'AirFlow',
    attributes: { material: 'Steel Mesh', ventilated: 'yes' },
  },
  {
    id: 'COMP_012',
    title: 'Dual Monitor and Laptop Stand Combo',
    category: 'Electronics > Computer Accessories > Monitor Stands',
    price: 78.00,
    rating: 4.5,
    reviewCount: 430,
    brand: 'MultiDesk',
    attributes: { dualMonitor: 'yes', laptopSlot: 'yes' },
  },

  // More irrelevant products that might match keywords
  {
    id: 'COMP_013',
    title: 'Laptop Bag - Premium Aluminum Accents',
    category: 'Electronics > Bags > Laptop Bags',
    price: 59.99,
    rating: 4.3,
    reviewCount: 1100,
    brand: 'TechBag',
    attributes: { material: 'Leather', capacity: '15 inch' },
  },
  {
    id: 'COMP_014',
    title: 'Aluminum Keyboard Stand for Desktop',
    category: 'Electronics > Computer Accessories > Keyboard Stands',
    price: 44.00,
    rating: 4.2,
    reviewCount: 340,
    brand: 'TypeDesk',
    attributes: { material: 'Aluminum', ergonomic: 'yes' },
  },
  {
    id: 'COMP_015',
    title: 'Height Adjustable Standing Desk Converter',
    category: 'Office Furniture > Desks > Standing Desks',
    price: 159.00,
    rating: 4.6,
    reviewCount: 890,
    brand: 'StandUp',
    attributes: { adjustable: 'yes', sitStand: 'yes' },
  },
];

/**
 * Catalog search function
 * In a real system, this would query a product database/API
 */
export function searchCatalog(keywords: string[]): Product[] {
  const keywordSet = new Set(keywords.map(k => k.toLowerCase()));

  // Filter products that match at least one keyword
  return productCatalog.filter(product => {
    const searchText = `${product.title} ${product.category} ${product.brand}`.toLowerCase();

    for (const keyword of keywordSet) {
      if (searchText.includes(keyword)) {
        return true;
      }
    }
    return false;
  });
}
