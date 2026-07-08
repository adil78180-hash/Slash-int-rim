import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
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
  status: string;
  notes?: string | null;
  created_at: string;
  decided_at?: string | null;
};

type StatusFilter = "all" | "pending" | "approved" | "refused" | "paid";

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Toutes" },
  { key: "pending", label: "En attente" },
  { key: "approved", label: "Approuvées" },
  { key: "paid", label: "Payées" },
  { key: "refused", label: "Refusées" },
];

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

export default function AdminAdvancesPage() {
  const [items, setItems] = useState<Advance[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [actioning, setActioning] = useState<{ advance: Advance; status: string } | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const load = useCallback(async () => {
    try {
      const qs = filter === "all" ? "" : `?status=${filter}`;
      const res = await api<Advance[]>(`/admin/advances${qs}`);
      setItems(res);
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const doDecide = async () => {
    if (!actioning) return;
    setSubmitting(true);
    try {
      await api(`/admin/advances/${actioning.advance.id}`, {
        method: "PATCH",
        body: { status: actioning.status, notes: notes.trim() || null },
      });
      setActioning(null);
      setNotes("");
      await load();
      showToast("Décision enregistrée");
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (a: Advance) => {
    const doDelete = async () => {
      try {
        await api(`/admin/advances/${a.id}`, { method: "DELETE" });
        await load();
        showToast("Demande supprimée");
      } catch (e: any) {
        showToast(e.message || "Erreur");
      }
    };
    if (Platform.OS === "web") {
      if (confirm(`Supprimer cette demande d'acompte de ${a.candidate_name} ?`)) doDelete();
      return;
    }
    Alert.alert("Supprimer", `Supprimer cette demande d'acompte ?`, [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer", style: "destructive", onPress: doDelete },
    ]);
  };

  const totalPending = items
    .filter((a) => a.status === "pending")
    .reduce((s, a) => s + a.amount, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Demandes d&apos;acompte</Text>
          <Text style={styles.subtitle}>
            {items.length} · {totalPending.toFixed(2)} € en attente
          </Text>
        </View>
      </View>

      <View style={styles.filters}>
        {FILTERS.map((f) => {
          const active = f.key === filter;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
              testID={`filter-${f.key}`}
            >
              <Text style={[styles.filterTxt, active && styles.filterTxtActive]}>{f.label}</Text>
            </Pressable>
          );
        })}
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
              <Text style={styles.emptyTxt}>Aucune demande</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`admin-advance-${item.id}`}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.candidate}>{item.candidate_name || "—"}</Text>
                  <Text style={styles.amount}>{item.amount.toFixed(2)} €</Text>
                </View>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + "22" }]}>
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.badgeTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>
              {item.reason ? <Text style={styles.reasonTxt}>{item.reason}</Text> : null}
              <Text style={styles.metaTxt}>Demandée le {formatDateTime(item.created_at)}</Text>
              {item.decided_at ? (
                <Text style={styles.metaTxt}>Traitée le {formatDateTime(item.decided_at)}</Text>
              ) : null}
              {item.notes ? (
                <View style={styles.notesBox}>
                  <Text style={styles.notesLabel}>Note</Text>
                  <Text style={styles.notesTxt}>{item.notes}</Text>
                </View>
              ) : null}
              <View style={styles.actions}>
                {item.status === "pending" && (
                  <>
                    <Pressable
                      onPress={() => {
                        setNotes("");
                        setActioning({ advance: item, status: "approved" });
                      }}
                      style={[styles.actionBtn, styles.approveBtn]}
                      testID={`approve-${item.id}`}
                    >
                      <Ionicons name="checkmark" size={14} color={colors.success} />
                      <Text style={styles.approveTxt}>Approuver</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setNotes("");
                        setActioning({ advance: item, status: "refused" });
                      }}
                      style={[styles.actionBtn, styles.refuseBtn]}
                      testID={`refuse-${item.id}`}
                    >
                      <Ionicons name="close" size={14} color={colors.error} />
                      <Text style={styles.refuseTxt}>Refuser</Text>
                    </Pressable>
                  </>
                )}
                {item.status === "approved" && (
                  <Pressable
                    onPress={() => {
                      setNotes("");
                      setActioning({ advance: item, status: "paid" });
                    }}
                    style={[styles.actionBtn, styles.payBtn]}
                    testID={`pay-${item.id}`}
                  >
                    <Ionicons name="cash" size={14} color={colors.onBrandPrimary} />
                    <Text style={styles.payTxt}>Marquer payée</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => handleDelete(item)}
                  style={[styles.actionBtn, styles.deleteBtn]}
                >
                  <Ionicons name="trash-outline" size={14} color={colors.error} />
                  <Text style={styles.refuseTxt}>Supprimer</Text>
                </Pressable>
              </View>
            </View>
          )}
        />
      )}

      <Modal
        transparent
        animationType="fade"
        visible={!!actioning}
        onRequestClose={() => setActioning(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {actioning?.status === "approved"
                ? "Approuver la demande"
                : actioning?.status === "refused"
                ? "Refuser la demande"
                : "Marquer comme payée"}
            </Text>
            <Text style={styles.modalSub}>
              {actioning?.advance.candidate_name} — {actioning?.advance.amount.toFixed(2)} €
            </Text>
            <Text style={styles.label}>Note (optionnel, visible par l&apos;intérimaire)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Ex. virement effectué, motif de refus…"
              placeholderTextColor={colors.muted}
              style={styles.input}
              multiline
              testID="decision-notes-input"
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setActioning(null)}
                style={[styles.btn, styles.btnSecondary]}
                disabled={submitting}
              >
                <Text style={styles.btnSecondaryTxt}>Annuler</Text>
              </Pressable>
              <Pressable
                onPress={doDecide}
                style={[styles.btn, styles.btnPrimary, submitting && { opacity: 0.6 }]}
                disabled={submitting}
                testID="confirm-decision-btn"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.btnPrimaryTxt}>Confirmer</Text>
                )}
              </Pressable>
            </View>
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
  backBtn: { padding: 6 },
  title: { fontSize: 22, fontWeight: "700", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  filters: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    flexWrap: "wrap",
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  filterChipActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  filterTxt: { color: colors.onSurfaceTertiary, fontSize: 12, fontWeight: "700" },
  filterTxtActive: { color: colors.onBrandPrimary },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: 120 },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, fontSize: 13 },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.sm },
  candidate: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  amount: { color: colors.onSurface, fontWeight: "800", fontSize: 18, marginTop: 2 },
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
  reasonTxt: { color: colors.onSurfaceTertiary, fontSize: 13, marginTop: 2 },
  metaTxt: { color: colors.muted, fontSize: 12 },
  notesBox: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    borderLeftWidth: 3,
    borderLeftColor: colors.brandPrimary,
  },
  notesLabel: { color: colors.brandPrimary, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  notesTxt: { color: colors.onSurface, fontSize: 13, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.sm, flexWrap: "wrap" },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  approveBtn: { borderColor: colors.success, backgroundColor: colors.success + "10" },
  approveTxt: { color: colors.success, fontWeight: "700", fontSize: 12 },
  refuseBtn: { borderColor: colors.error, backgroundColor: colors.error + "10" },
  refuseTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
  payBtn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandPrimary },
  payTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 12 },
  deleteBtn: { borderColor: colors.error, backgroundColor: "transparent" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  modalSub: { color: colors.muted, fontSize: 13 },
  label: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: spacing.sm, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
    minHeight: 60,
    textAlignVertical: "top",
  },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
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
