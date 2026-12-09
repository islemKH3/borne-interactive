// Configuration (variables d'environnement facultatives).
export const API = process.env.API_URL || 'http://localhost:3001';   // back de la borne
export const PORT = Number(process.env.PORT || 3002);                // middleware : flux d'état (SSE) et événements des capteurs
export const CARD = process.env.CARD || 'ETU-003';                   // carte de la personne qui marche dans la démonstration
