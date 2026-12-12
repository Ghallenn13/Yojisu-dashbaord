// En-tête des tickets et duplicatas (modifiable depuis l'outil Tickets clients).
export type Company = { name: string; legal: string; address: string; phone: string; siret: string; tva: string; footer: string };
export const DEFAULT_COMPANY: Company = { name: "Yojis'u", legal: "SARL UTO", address: "130 rue Bastide de Verdaches, 13290 Aix-en-Provence", phone: "04 42 38 96 21", siret: "527 646 152 00019", tva: "FR27527646152", footer: "Merci de votre visite !" };
