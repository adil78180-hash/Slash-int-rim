import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, API_BASE_URL, loadToken } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatEuros } from "@/src/utils/format";
import UploadInvoiceModal from "@/src/components/UploadInvoiceModal";

type Invoice = {
  id: string;
  number: string;
  company_id: string;
  company_name?: string;
  period_start: string;
  period_end: string;
  subtotal_ht: number;
  vat_rate: number;
  vat_amount: number;
  total_ttc: number;
  status: "draft" | "issued" | "paid" | "cancelled";
  issued_at?: string | null;
  due_date?: string | null;
  paid_at?: string | null;
  notes?: string | null;
  gocardless_link?: string | null;
  lines: any[];
  created_at: string;
  is_external?: boolean;
  has_external_pdf?: boolean;
  external_filename?: string | null;
};

const STATUS_VIS: Record<string, { label: string; bg: string; fg: string; icon: any }> = {
  draft: { label: "Brouillon", bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary, icon: "create-outline" },
  issued: { label: "Émise", bg: "#FEF3C7", fg: "#92400E", icon: "paper-plane" },
  paid: { label: "Payée", bg: "#DCFCE7", fg: "#15803D", icon: "checkmark-circle" },
  cancelled: { label: "Annulée", bg: "#FEE2E2", fg: "#B91C1C", icon: "close-circle" },
};

export default function InvoicesScreen() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const isCompany = user?.role === "company";
  const [items, setItems] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const url = isAdmin ? "/admin/invoices" : "/invoices/me";
      const data = await api<Invoice[]>(url);
      setItems(data);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generateForMonth = async () => {
    const now = new Date();
    const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const prevD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prev = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, "0")}`;
    const run = async (m: string) => {
      setBusy(true);
      try {
        const res = await api<{ created: string[]; count: number }>("/admin/invoices/generate", {
          method: "POST",
          body: { month: m },
        });
        if (res.count === 0) Alert.alert("Aucune facture", "Aucun relevé validé sur cette période");
        else Alert.alert("Factures créées", res.created.join(", "));
        await load();
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "");
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === "web") {
      const m = (typeof window !== "undefined" ? window.prompt(`Mois (YYYY-MM)\nCourant: ${cur}\nPrécédent: ${prev}`, prev) : null);
      if (m === null) return;
      run(m.trim() || prev);
    } else {
      Alert.alert("Générer factures", "Choisir la période", [
        { text: "Mois courant", onPress: () => run(cur) },
        { text: "Mois précédent", onPress: () => run(prev) },
        { text: "Annuler", style: "cancel" },
      ]);
    }
  };

  const setStatus = async (id: string, status: "issued" | "paid" | "cancelled") => {
    try {
      await api(`/admin/invoices/${id}/status`, { method: "PATCH", body: { status } });
      await load();
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "");
    }
  };

  const confirmAndDeleteInvoice = (inv: Invoice) => {
    if (!isAdmin) return;
    const label = `Facture ${inv.number} — ${inv.company_name || ""} · ${inv.total_ttc.toFixed(2)} € TTC`;
    const doDelete = async () => {
      try {
        await api(`/admin/invoices/${inv.id}`, { method: "DELETE" });
        await load();
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "");
      }
    };
    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(`Supprimer définitivement cette facture ?\n\n${label}\n\nCette action est irréversible.`)
      ) {
        void doDelete();
      }
      return;
    }
    Alert.alert(
      "Supprimer cette facture ?",
      `${label}\n\nCette action est irréversible.`,
      [
        { text: "Annuler", style: "cancel" },
        { text: "Supprimer", style: "destructive", onPress: () => { void doDelete(); } },
      ]
    );
  };

  const openPdf = async (inv: Invoice) => {
    const base = API_BASE_URL;
    const token = await loadToken();
    // Open invoice HTML in new tab (browser) with token via fetch + blob
    const url = `${base}/api/invoices/${inv.id}/pdf`;
    if (Platform.OS === "web") {
      try {
        const resp = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!resp.ok) throw new Error("Téléchargement échoué");
        const html = await resp.text();
        const blob = new Blob([html], { type: "text/html" });
        const u = URL.createObjectURL(blob);
        const w = window.open(u, "_blank");
        if (!w) Alert.alert("Bloqué", "Autorise les pop-ups pour cet onglet");
        setTimeout(() => URL.revokeObjectURL(u), 120000);
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "");
      }
    } else {
      Alert.alert("Aperçu PDF", "Utilise l'admin web pour télécharger le PDF");
    }
  };

  const payWithStripe = async (inv: Invoice) => {
    setBusy(true);
    try {
      const origin =
        Platform.OS === "web" && typeof window !== "undefined"
          ? window.location.origin
          : API_BASE_URL;
      const res = await api<{ session_id: string; url: string }>(
        "/payments/checkout-session",
        {
          method: "POST",
          body: {
            invoice_id: inv.id,
            success_url: `${origin}/invoices?paid=1`,
            cancel_url: `${origin}/invoices?cancel=1`,
          },
        }
      );
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.location.href = res.url;
      } else {
        // On native, open the Stripe URL in the system browser
        const Linking = await import("expo-linking");
        await Linking.openURL(res.url);
      }
    } catch (e: any) {
      Alert.alert("Paiement", e.message || "Impossible de démarrer le paiement");
    } finally {
      setBusy(false);
    }
  };

  // Aggregate stats for admin
  const totalCA = items.reduce((a, b) => a + (b.status === "paid" ? b.total_ttc : 0), 0);
  const totalEnAttente = items.reduce((a, b) => a + (b.status === "issued" ? b.total_ttc : 0), 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: true, title: "Factures" }} />

      {isAdmin && (
        <View style={styles.header}>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Ionicons name="cash" size={16} color={colors.success} />
              <Text style={styles.statValue}>{formatEuros(totalCA)}</Text>
              <Text style={styles.statLabel}>CA encaissé</Text>
            </View>
            <View style={styles.stat}>
              <Ionicons name="time" size={16} color={"#92400E"} />
              <Text style={styles.statValue}>{formatEuros(totalEnAttente)}</Text>
              <Text style={styles.statLabel}>En attente</Text>
            </View>
            <View style={styles.stat}>
              <Ionicons name="document-text" size={16} color={colors.brandPrimary} />
              <Text style={styles.statValue}>{items.length}</Text>
              <Text style={styles.statLabel}>Factures</Text>
            </View>
          </View>
          <Pressable
            testID="generate-invoices-btn"
            style={[styles.genBtn, busy && { opacity: 0.6 }]}
            onPress={generateForMonth}
            disabled={busy}
          >
            {busy ? <ActivityIndicator color={colors.onBrandPrimary} /> : (
              <>
                <Ionicons name="add-circle" size={18} color={colors.onBrandPrimary} />
                <Text style={styles.genTxt}>Générer factures du mois</Text>
              </>
            )}
          </Pressable>
          <Pressable
            testID="upload-invoice-btn"
            style={[styles.uploadCta]}
            onPress={() => setUploadOpen(true)}
          >
            <Ionicons name="cloud-upload-outline" size={18} color={colors.brandPrimary} />
            <Text style={styles.uploadCtaTxt}>Téléverser une facture PDF</Text>
          </Pressable>
        </View>
      )}

      {isCompany && items.length > 0 && (
        <View style={styles.gcBanner}>
          <Ionicons name="card" size={18} color={"#92400E"} />
          <View style={{ flex: 1 }}>
            <Text style={styles.gcTitle}>Mandat SEPA (paiement automatique)</Text>
            <Text style={styles.gcSub}>
              Configure un prélèvement automatique pour ne plus avoir à payer manuellement
            </Text>
          </View>
          <Pressable
            testID="open-gc-link"
            onPress={() => {
              if (Platform.OS === "web") {
                window.open(items[0].gocardless_link || "https://manage.gocardless.com", "_blank");
              }
            }}
            style={styles.gcBtn}
          >
            <Text style={styles.gcBtnTxt}>Configurer</Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 32 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="document-text-outline" size={42} color={colors.muted} />
              <Text style={styles.emptyTxt}>
                {isAdmin
                  ? "Aucune facture. Cliquez sur \"Générer factures du mois\"."
                  : "Aucune facture pour le moment."}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const v = STATUS_VIS[item.status] || STATUS_VIS.draft;
            return (
              <View testID={`invoice-${item.number}`} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.cardTitleRow}>
                      <Text style={styles.cardTitle}>{item.number}</Text>
                      {item.is_external ? (
                        <View style={styles.extBadge}>
                          <Ionicons name="link-outline" size={10} color={colors.brandPrimary} />
                          <Text style={styles.extBadgeTxt}>Externe</Text>
                        </View>
                      ) : null}
                      {item.status === "payment_pending" ? (
                        <View style={[styles.extBadge, { backgroundColor: "#635BFF22", borderColor: "#635BFF" }]}>
                          <Ionicons name="card" size={10} color="#635BFF" />
                          <Text style={[styles.extBadgeTxt, { color: "#635BFF" }]}>Stripe en cours</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.cardSub}>
                      {item.company_name} · {new Date(item.period_start).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}
                    </Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: v.bg }]}>
                    <Ionicons name={v.icon} size={11} color={v.fg} />
                    <Text style={[styles.statusTxt, { color: v.fg }]}>{v.label}</Text>
                  </View>
                </View>

                <View style={styles.amountRow}>
                  <View>
                    <Text style={styles.amount}>{formatEuros(item.total_ttc)}</Text>
                    <Text style={styles.amountSub}>
                      HT {formatEuros(item.subtotal_ht)} + TVA {Math.round(item.vat_rate * 100)}%
                    </Text>
                  </View>
                  {item.due_date && (
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.dueLabel}>Échéance</Text>
                      <Text style={styles.dueDate}>{new Date(item.due_date).toLocaleDateString("fr-FR")}</Text>
                    </View>
                  )}
                </View>

                <View style={styles.actions}>
                  <Pressable
                    testID={`open-pdf-${item.id}`}
                    style={styles.btnGhost}
                    onPress={() => openPdf(item)}
                  >
                    <Ionicons name="document-text" size={14} color={colors.brandPrimary} />
                    <Text style={styles.btnGhostTxt}>Aperçu PDF</Text>
                  </Pressable>
                  {isCompany && item.status !== "paid" && item.status !== "cancelled" && (
                    <Pressable
                      testID={`pay-stripe-${item.id}`}
                      style={[styles.btnPrimary, { backgroundColor: "#635BFF" }]}
                      onPress={() => payWithStripe(item)}
                    >
                      <Ionicons name="card" size={14} color="#fff" />
                      <Text style={[styles.btnPrimaryTxt, { color: "#fff" }]}>Payer maintenant</Text>
                    </Pressable>
                  )}
                  {isAdmin && item.status === "draft" && (
                    <Pressable style={styles.btnPrimary} onPress={() => setStatus(item.id, "issued")}>
                      <Ionicons name="paper-plane" size={14} color={colors.onBrandPrimary} />
                      <Text style={styles.btnPrimaryTxt}>Émettre</Text>
                    </Pressable>
                  )}
                  {isAdmin && (item.status === "issued" || item.status === "draft") && (
                    <Pressable
                      style={[styles.btnPrimary, { backgroundColor: "#16A34A" }]}
                      onPress={() => setStatus(item.id, "paid")}
                    >
                      <Ionicons name="checkmark" size={14} color="#fff" />
                      <Text style={[styles.btnPrimaryTxt, { color: "#fff" }]}>Marquer payée</Text>
                    </Pressable>
                  )}
                  {isAdmin && (
                    <Pressable
                      testID={`inv-delete-${item.id}`}
                      style={[styles.btnPrimary, { backgroundColor: colors.error + "18", borderWidth: 1, borderColor: colors.error + "60" }]}
                      onPress={() => confirmAndDeleteInvoice(item)}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.error} />
                      <Text style={[styles.btnPrimaryTxt, { color: colors.error }]}>Supprimer</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}

      <UploadInvoiceModal
        visible={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onCreated={() => load()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { padding: spacing.md, gap: spacing.sm },
  statsRow: { flexDirection: "row", gap: spacing.sm },
  stat: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "flex-start",
  },
  statValue: { fontWeight: "800", fontSize: 14, color: colors.onSurface },
  statLabel: { color: colors.muted, fontSize: 10 },
  genBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  genTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },

  gcBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF3C7",
    margin: spacing.md,
    marginBottom: 0,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderLeftWidth: 4,
    borderLeftColor: colors.brandPrimary,
  },
  gcTitle: { fontWeight: "800", color: "#92400E", fontSize: 13 },
  gcSub: { fontSize: 11, color: "#92400E", opacity: 0.85 },
  gcBtn: { backgroundColor: colors.brandPrimary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  gcBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 12 },

  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, textAlign: "center" },

  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  cardTitle: { fontWeight: "800", fontSize: 16, color: colors.onSurface },
  cardSub: { color: colors.muted, fontSize: 12, marginTop: 1 },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  statusTxt: { fontSize: 11, fontWeight: "700" },

  amountRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  amount: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  amountSub: { fontSize: 11, color: colors.muted },
  dueLabel: { fontSize: 10, color: colors.muted, fontWeight: "700" },
  dueDate: { fontWeight: "700", color: colors.onSurface, fontSize: 13 },

  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  btnGhost: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: colors.brandPrimary, borderRadius: radius.pill,
  },
  btnGhostTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 12 },
  btnPrimary: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: colors.brandPrimary, paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: radius.pill,
  },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 12 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  extBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSecondary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  extBadgeTxt: { color: colors.brandPrimary, fontSize: 10, fontWeight: "800" },
  uploadCta: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  uploadCtaTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
});
