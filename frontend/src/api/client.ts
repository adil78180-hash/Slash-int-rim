import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// ---------------------------------------------------------------------------
// FORCED API URL (temporary override)
//
// The user wants the DEPLOYED mobile app to talk to the PREVIEW backend
// (where all their test users live) instead of the fresh production one
// that Emergent creates when you click "Publier".
//
// Setting this constant forces the client to always use the preview URL,
// regardless of what Emergent injects at build time via
// EXPO_PUBLIC_BACKEND_URL. To switch back to a dynamic per-environment URL
// simply set FORCED_API_URL to `null`.
// ---------------------------------------------------------------------------
const FORCED_API_URL: string | null =
  "https://booking-interim.preview.emergentagent.com";

const BASE =
  FORCED_API_URL || process.env.EXPO_PUBLIC_BACKEND_URL;

// Exposed for other modules (contracts, invoices, admin dashboard) that need to
// build direct fetch URLs (e.g. to view PDFs). Always ends without trailing slash.
export const API_BASE_URL: string = (BASE || "").replace(/\/$/, "");

const TOKEN_KEY = "slash_interim_token";

export async function saveToken(token: string) {
  if (Platform.OS === "web") {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {}
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function loadToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }
  return await SecureStore.getItemAsync(TOKEN_KEY);
}

export async function clearToken() {
  if (Platform.OS === "web") {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {}
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

type Options = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: any;
  auth?: boolean;
};

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.auth !== false) {
    const t = await loadToken();
    if (t) headers["Authorization"] = `Bearer ${t}`;
  }
  const res = await fetch(`${BASE}/api${path}`, {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = data?.detail || `HTTP ${res.status}`;
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return data as T;
}

export type Role = "candidate" | "company";

export type DocumentStatus = "missing" | "pending" | "verified" | "rejected";

export type UserDocument = {
  status: DocumentStatus;
  uploaded_at?: string | null;
  reviewed_at?: string | null;
  notes?: string | null;
  has_file: boolean;
  label: string;
};

export type DocumentsSummary = Record<string, UserDocument>;

export const DOCUMENT_TYPE_ORDER = [
  "id_card",
  "vital_card",
  "address_proof",
  "rib",
  "cv",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPE_ORDER)[number];

export const LEGAL_MOTIFS: { key: string; label: string }[] = [
  { key: "remplacement_absent", label: "Remplacement d'un salarié absent" },
  { key: "attente_cdi", label: "Remplacement dans l'attente de l'entrée en service d'un salarié en CDI" },
  { key: "depart_definitif", label: "Remplacement d'un salarié dont le contrat est suspendu" },
  { key: "surcroit_activite", label: "Accroissement temporaire d'activité" },
  { key: "saisonnier", label: "Emploi à caractère saisonnier" },
  { key: "usage", label: "Contrat d'usage (secteurs définis par décret)" },
  { key: "emploi_temporaire", label: "Emploi pour lequel il est d'usage constant de ne pas recourir au CDI" },
  { key: "commande_export", label: "Commande exceptionnelle à l'exportation" },
  { key: "travaux_urgents", label: "Travaux urgents de sécurité" },
  { key: "remplacement_chef", label: "Remplacement d'un chef d'entreprise" },
];

export type User = {
  id: string;
  email: string;
  role: Role;
  full_name?: string | null;
  company_name?: string | null;
  phone?: string | null;
  city?: string | null;
  bio?: string | null;
  skills: string[];
  sectors: string[];
  documents_summary?: DocumentsSummary;
  created_at: string;
};

export type Mission = {
  id: string;
  company_id: string;
  company_name?: string | null;
  title: string;
  sector: string;
  description: string;
  location: string;
  start_date: string;
  end_date: string;
  hourly_rate: number;
  required_count: number;
  requirements: string[];
  status: string;
  created_at: string;
};

export type Application = {
  id: string;
  mission_id: string;
  candidate_id: string;
  candidate_name?: string | null;
  candidate_email?: string | null;
  candidate_city?: string | null;
  candidate_skills: string[];
  mission_title?: string | null;
  mission_sector?: string | null;
  mission_location?: string | null;
  mission_start?: string | null;
  mission_end?: string | null;
  status: string;
  message?: string | null;
  created_at: string;
};

export type Booking = {
  id: string;
  mission_id: string;
  mission_title: string;
  candidate_id: string;
  candidate_name?: string | null;
  company_id: string;
  company_name?: string | null;
  location: string;
  start_date: string;
  end_date: string;
  hourly_rate: number;
  status: string;
  created_at: string;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancelled_by_role?: string | null;
  cancel_reason?: string | null;
};

export type Contract = {
  id: string;
  booking_id: string;
  mission_id: string;
  mission_title?: string | null;
  candidate_id: string;
  candidate_name?: string | null;
  company_id: string;
  company_name?: string | null;
  number: string;
  type: string; // "mission" | "mise_a_disposition"
  status: string; // "draft" | "pending_candidate" | "pending_company" | "signed" | "cancelled"
  motif?: string | null;
  motif_label?: string | null;
  location?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  hourly_rate?: number | null;
  generated_at: string;
  candidate_signed_at?: string | null;
  company_signed_at?: string | null;
  updated_at?: string | null;
  notes?: string | null;
  is_external?: boolean;
  external_filename?: string | null;
  has_external_pdf?: boolean;
};
