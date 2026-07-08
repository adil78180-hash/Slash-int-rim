import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateTime } from "@/src/utils/format";

type Advance = {
  id: string;
  candidate_id: string;
  candidate_name?: string | null;
  amount: number;
  reason?: string | null;
  mission_id?: string | null;
  mission_title?: string | null;
  status: "pending" | "approved" | "refused" | "paid" | string;
  notes?: string | null;
  created_at: string;
  decided_at?: string | null;
};

function statusColor(s: string) {
  if (s === "approved") return colors.success;
  if (s === "paid") return colors.brandPrimary;
  if (s === "refused") return colors.error;
  return colors.warning;
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    pending: "En attente",
    approved: "Approuvée",
    refused: "Refusée",
    paid: "Payée",
  };
  return map[s] || s;
}

export default function CandidateAdvancesPage() {
  const [items, setItems] = useState<Advance[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const load = useCallback(async () => {
    try {
      const res = await api<Advance[]>("/advances/me");
      setItems(res);
    } catch (e: any) {
      showToast(e.message || "Erreur de chargement");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const submit = async () => {
    setError(null);
    const amt = parseFloat(amount.replace(",", "."));
    if (!isFinite(amt) || amt <= 0) return setError("Montant invalide");
    if (amt > 5000) return setError("Montant maximum : 5000 €");
    setSubmitting(true);
    try {
      await api("/advances", {
        method: "POST",
        body: { amount: amt, reason: reason.trim() || null },
      });
      setModalOpen(false);
      setAmount("");
      setReason("");
      await load();
      showToast("Demande envoyée");
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setSubmitting(false);
    }
  };

  const totalPending = items
    .filter((a) => a.status === "pending")
    .reduce((s, a) => s + a.amount, 0);
  const totalPaid = items
    .filter((a) => a.status === "paid")
    .reduce((s, a) => s + a.amount, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Mes acomptes</Text>
          <Text style={styles.subtitle}>{items.length} demande(s)</Text>
        </View>
        <Pressable
          onPress={() => {
            setError(null);
            setModalOpen(true);
          }}
          style={styles.newBtn}
          testID="new-advance-btn"
        >
          <Ionicons name="add" size={18} color={colors.onBrandPrimary} />
        </Pressable>
      </View>

      <View style={styles.kpis}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>En attente</Text>
          <Text style={styles.kpiValue}>{totalPending.toFixed(2)} €</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Déjà payé</Text>
          <Text style={[styles.kpiValue, { color: colors.brandPrimary }]}>
            {totalPaid.toFixed(2)} €
          </Text>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(a) => a.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="wallet-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucune demande d&apos;acompte</Text>
              <Text style={styles.emptySub}>
                Appuyez sur le bouton + pour demander un acompte sur salaire
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`advance-${item.id}`}>
              <View style={styles.cardTop}>
                <Text style={styles.amount}>{item.amount.toFixed(2)} €</Text>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + "22" }]}>
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.badgeTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>
              {item.reason ? (
                <Text style={styles.reasonTxt}>{item.reason}</Text>
              ) : null}
              <Text style={styles.metaTxt}>
                Demandé le {formatDateTime(item.created_at)}
              </Text>
              {item.decided_at ? (
                <Text style={styles.metaTxt}>
                  Traitée le {formatDateTime(item.decided_at)}
                </Text>
              ) : null}
              {item.notes ? (
                <View style={styles.notesBox}>
                  <Text style={styles.notesLabel}>Note admin</Text>
                  <Text style={styles.notesTxt}>{item.notes}</Text>
                </View>
              ) : null}
            </View>
          )}
        />
      )}

      <Modal
        transparent
        animationType="slide"
        visible={modalOpen}
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Demande d&apos;acompte</Text>
              <Pressable onPress={() => setModalOpen(false)} disabled={submitting}>
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: spacing.md }}>
              <Text style={styles.modalHint}>
                Un acompte est une avance sur votre prochain salaire, versée directement
                par l&apos;agence. Le montant sera déduit de votre bulletin de paie.
              </Text>
              <Text style={styles.label}>Montant demandé (€)</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="Ex. 300"
                keyboardType="decimal-pad"
                placeholderTextColor={colors.muted}
                style={styles.input}
                testID="advance-amount-input"
              />
              <Text style={styles.label}>Motif (optionnel)</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Ex. loyer, dépense exceptionnelle…"
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.textArea]}
                multiline
                testID="advance-reason-input"
              />
              {error && <Text style={styles.error}>{error}</Text>}
              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setModalOpen(false)}
                  style={[styles.btn, styles.btnSecondary]}
                  disabled={submitting}
                >
                  <Text style={styles.btnSecondaryTxt}>Annuler</Text>
                </Pressable>
                <Pressable
                  onPress={submit}
                  style={[styles.btn, styles.btnPrimary, submitting && { opacity: 0.6 }]}
                  disabled={submitting}
                  testID="submit-advance-btn"
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.onBrandPrimary} />
                  ) : (
                    <Text style={styles.btnPrimaryTxt}>Envoyer la demande</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {toast && (
        <View style={styles.toast}>
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  backBtn: { padding: 6, borderRadius: radius.md },
  title: { fontSize: 22, fontWeight: "700", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  newBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  kpis: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  kpiCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  kpiValue: { color: colors.onSurface, fontSize: 20, fontWeight: "800", marginTop: 2 },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: 120 },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.xs },
  emptyTxt: { color: colors.onSurface, fontSize: 15, fontWeight: "700", marginTop: spacing.sm },
  emptySub: { color: colors.muted, fontSize: 12, textAlign: "center" },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  amount: { color: colors.onSurface, fontWeight: "800", fontSize: 20 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeTxt: { fontSize: 11, fontWeight: "700" },
  reasonTxt: { color: colors.onSurface, fontSize: 13, marginTop: 4 },
  metaTxt: { color: colors.muted, fontSize: 12 },
  notesBox: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    borderLeftWidth: 3,
    borderLeftColor: colors.brandPrimary,
  },
  notesLabel: { color: colors.brandPrimary, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  notesTxt: { color: colors.onSurface, fontSize: 13, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    maxHeight: "85%",
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  modalHint: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    color: colors.onSurface,
    fontSize: 12,
    lineHeight: 18,
  },
  label: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: spacing.md, marginBottom: 6, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
  },
  textArea: { minHeight: 60, textAlignVertical: "top" },
  error: {
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.error + "10",
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
  },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  btn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: "center" },
  btnSecondary: { backgroundColor: colors.surfaceTertiary },
  btnSecondaryTxt: { color: colors.onSurface, fontWeight: "700" },
  btnPrimary: { backgroundColor: colors.brandPrimary },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800" },
  toast: {
    position: "absolute",
    bottom: 30,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
