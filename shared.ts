export type Product = {
  id: number;
  name: string;
  origin: string;
  roast: 'Light' | 'Medium' | 'Dark' | 'Decaf';
  notes: string;
  price: number;
  stock: number;
};
export type Line = { productId: number; quantity: number };
export type Order = {
  paid: number;
  refunded: number;
  id: number;
  name: string;
  email: string;
  createdAt: string;
  status: 'Received' | 'Ready' | 'Collected' | 'Cancelled';
  total: number;
  items: (Line & { name: string; price: number })[];
};
