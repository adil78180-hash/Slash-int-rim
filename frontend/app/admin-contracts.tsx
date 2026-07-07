import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useFocusEffect, router } from "expo-router";
import Constants from "expo-constants";
import { Ionicons } from "@expo/vector-icons";
import { api, Contract, loadToken } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";
import ExternalContractModal from "@/src/components/ExternalContractModal";

type StatusFilter = "all" | "draft" | "pending_candidate" | "pending_company" | "signed" | "cancelled";
type TypeFilter = "all" | "mission" | "mise_a_disposition";

const RAW_BACKEND =
  (Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL as string | undefined) ||
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  "";
const BACKEND_URL = RAW_BACKEND.replace(/\/$/, "");

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Tous" },
  { key: "draft", label: "Brouillon" },
  { key: "pending_candidate", label: "À signer (intérimaire)" },
  { key: "pending_company", label: "À signer (entreprise)" },
  { key: "signed", label: "Signés" },
  { key: "cancelled", label: "Annulés" },
];

const TYPE_FILTERS: { key: TypeFilter; label: string }[] = [
  { key: "all", label: "Tous types" },
  { key: "mission", label: "Contrat mission" },
  { key: "mise_a_disposition", label: "Mise à dispo." },
];

function statusColor(s: string) {
  if (s === "signed") return colors.success;
  if (s === "cancelled") return colors.error;
  if (s === "pending_candidate" || s === "pending_company") return colors.warning;
  return colors.brandPrimary;
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    draft: "Brouillon",
    pending_candidate: "À signer (intérimaire)",
    pending_company: "À signer (entreprise)",
    signed: "Signé",
    cancelled: "Annulé",
  };
  return map[s] || s;
}

function typeLabel(t: string) {
  if (t === "mission") return "Contrat de mission (intérimaire)";
  if (t === "mise_a_disposition") return "Mise à disposition (entreprise)";
  return t;
}

export default function AdminContractsPage() {
  const [items, setItems] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [toast, setToast] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultType, setModalDefaultType] = useState<"mission" | "mise_a_disposition">(
    "mission"
  );

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const load = useCallback(async () => {
    try {
      const parts: string[] = [];
      if (statusFilter !== "all") parts.push(`status=${statusFilter}`);
      if (typeFilter !== "all") parts.push(`type=${typeFilter}`);
      const qs = parts.length ? `?${parts.join("&")}` : "";
      const res = await api<Contract[]>(`/admin/contracts${qs}`);
      setItems(res);
    } catch (e: any) {
      showToast(e.message || "Erreur de chargement");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter, typeFilter]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const handleView = async (c: Contract) => {
    try {
      const token = await loadToken();
      // External contracts with an uploaded PDF are served as binary
      if (c.is_external && c.has_external_pdf) {
        const res = await fetch(`${BACKEND_URL}/api/admin/contracts/${c.id}/attachment`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const blob = await res.blob();
        if (Platform.OS === "web" && typeof window !== "undefined") {
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
        } else {
          showToast("Aperçu PDF disponible sur navigateur web");
        }
        return;
      }
      const res = await fetch(`${BACKEND_URL}/api/contracts/${c.id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const html = await res.text();
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank");
      } else {
        Alert.alert("Aperçu contrat", "Ouvrez depuis un navigateur web pour l'aperçu PDF.");
      }
    } catch (e: any) {
      showToast(e.message || "Impossible d'ouvrir le PDF");
    }
  };

  const handleCancel = async (c: Contract) => {
    const doCancel = async () => {
      try {
        await api(`/admin/contracts/${c.id}`, {
          method: "PATCH",
          body: { status: "cancelled" },
        });
        await load();
        showToast("Contrat annulé");
      } catch (e: any) {
        showToast(e.message || "Erreur");
      }
    };
    if (Platform.OS === "web") {
      if (confirm(`Annuler le contrat ${c.number} ?`)) doCancel();
      return;
    }
    Alert.alert("Annuler", `Annuler le contrat ${c.number} ?`, [
      { text: "Retour", style: "cancel" },
      { text: "Annuler contrat", style: "destructive", onPress: doCancel },
    ]);
  };

  const handleDelete = async (c: Contract) => {
    const doDelete = async () => {
      try {
        await api(`/admin/contracts/${c.id}`, { method: "DELETE" });
        await load();
        showToast("Contrat supprimé");
      } catch (e: any) {
        showToast(e.message || "Erreur");
      }
    };
    if (Platform.OS === "web") {
      if (confirm(`Supprimer définitivement le contrat ${c.number} ?`)) doDelete();
      return;
    }
    Alert.alert("Supprimer", `Supprimer définitivement le contrat ${c.number} ?`, [
      { text: "Retour", style: "cancel" },
      { text: "Supprimer", style: "destructive", onPress: doDelete },
    ]);
  };

  const handleRegenerate = async (c: Contract) => {
    try {
      await api(`/admin/bookings/${c.booking_id}/contracts/generate`, { method: "POST" });
      await load();
      showToast("Contrats régénérés");
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} testID="back-btn">
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Contrats</Text>
          <Text style={styles.subtitle}>{items.length} contrat(s)</Text>
        </View>
        <Pressable
          onPress={() => {
            setModalDefaultType("mission");
            setModalOpen(true);
          }}
          style={styles.newBtn}
          testID="new-external-contract-btn"
        >
          <Ionicons name="add" size={16} color={colors.onBrandPrimary} />
          <Text style={styles.newBtnTxt}>Nouveau</Text>
        </Pressable>
      </View>

      <View style={styles.quickCreate}>
        <Pressable
          onPress={() => {
            setModalDefaultType("mission");
            setModalOpen(true);
          }}
          style={[styles.quickBtn, styles.quickBtnMission]}
          testID="quick-mission-btn"
        >
          <Ionicons name="person-add-outline" size={16} color={colors.brandPrimary} />
          <Text style={styles.quickBtnTxt}>+ Contrat de mission externe</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setModalDefaultType("mise_a_disposition");
            setModalOpen(true);
          }}
          style={[styles.quickBtn, styles.quickBtnMad]}
          testID="quick-mad-btn"
        >
          <Ionicons name="business-outline" size={16} color={colors.brandPrimary} />
          <Text style={styles.quickBtnTxt}>+ Mise à disposition externe</Text>
        </Pressable>
      </View>

      <View style={styles.filtersBlock}>
        <View style={styles.filters}>
          {STATUS_FILTERS.map((f) => {
            const active = f.key === statusFilter;
            return (
              <Pressable
                key={f.key}
                onPress={() => setStatusFilter(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
                testID={`status-filter-${f.key}`}
              >
                <Text style={[styles.filterTxt, active && styles.filterTxtActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.filters}>
          {TYPE_FILTERS.map((f) => {
            const active = f.key === typeFilter;
            return (
              <Pressable
                key={f.key}
                onPress={() => setTypeFilter(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
                testID={`type-filter-${f.key}`}
              >
                <Text style={[styles.filterTxt, active && styles.filterTxtActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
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
              <Ionicons name="document-text-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucun contrat</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`admin-contract-${item.id}`}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <View style={styles.numberRow}>
                    <Text style={styles.cardNumber}>{item.number}</Text>
                    {item.is_external ? (
                      <View style={styles.externalBadge}>
                        <Ionicons name="link-outline" size={11} color={colors.brandPrimary} />
                        <Text style={styles.externalBadgeTxt}>Externe</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.cardType}>{typeLabel(item.type)}</Text>
                </View>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + "22" }]}>
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.badgeTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>

              <Text style={styles.mission} numberOfLines={1}>
                {item.mission_title}
              </Text>

              <View style={styles.metaRow}>
                <Ionicons name="business-outline" size={13} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.company_name || "—"}</Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons name="person-outline" size={13} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.candidate_name || "—"}</Text>
              </View>
              {item.start_date && item.end_date && (
                <View style={styles.metaRow}>
                  <Ionicons name="time-outline" size={13} color={colors.muted} />
                  <Text style={styles.metaTxt}>
                    {formatDateRange(item.start_date, item.end_date)}
                  </Text>
                </View>
              )}
              {item.motif_label && (
                <View style={styles.metaRow}>
                  <Ionicons name="flag-outline" size={13} color={colors.muted} />
                  <Text style={styles.metaTxt}>{item.motif_label}</Text>
                </View>
              )}
              <View style={styles.metaRow}>
                <Ionicons name="calendar-outline" size={13} color={colors.muted} />
                <Text style={styles.metaTxt}>Généré le {formatDateTime(item.generated_at)}</Text>
              </View>
              {(item.candidate_signed_at || item.company_signed_at) && (
                <View style={styles.metaRow}>
                  <Ionicons name="checkmark-circle" size={13} color={colors.success} />
                  <Text style={[styles.metaTxt, { color: colors.success }]}>
                    {item.type === "mission"
                      ? `Signé par intérimaire le ${formatDateTime(item.candidate_signed_at!)}`
                      : `Signé par entreprise le ${formatDateTime(item.company_signed_at!)}`}
                  </Text>
                </View>
              )}

              <View style={styles.actions}>
                <Pressable
                  onPress={() => handleView(item)}
                  style={[styles.actionBtn, styles.viewBtn]}
                  testID={`view-contract-${item.id}`}
                >
                  <Ionicons name="eye-outline" size={16} color={colors.brandPrimary} />
                  <Text style={styles.viewBtnTxt}>Voir PDF</Text>
                </Pressable>
                {!item.is_external && item.status !== "cancelled" && item.status !== "signed" && (
                  <Pressable
                    onPress={() => handleRegenerate(item)}
                    style={[styles.actionBtn, styles.regenBtn]}
                    testID={`regen-contract-${item.id}`}
                  >
                    <Ionicons name="refresh" size={16} color={colors.onSurface} />
                    <Text style={styles.regenBtnTxt}>Régénérer</Text>
                  </Pressable>
                )}
                {item.status !== "cancelled" && (
                  <Pressable
                    onPress={() => handleCancel(item)}
                    style={[styles.actionBtn, styles.cancelBtn]}
                    testID={`cancel-contract-${item.id}`}
                  >
                    <Ionicons name="close-circle-outline" size={16} color={colors.error} />
                    <Text style={styles.cancelBtnTxt}>Annuler</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => handleDelete(item)}
                  style={[styles.actionBtn, styles.deleteBtn]}
                  testID={`delete-contract-${item.id}`}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.error} />
                  <Text style={styles.deleteBtnTxt}>Supprimer</Text>
                </Pressable>
              </View>
            </View>
          )}
        />
      )}

      {toast && (
        <View style={styles.toast} testID="toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}

      <ExternalContractModal
        visible={modalOpen}
        defaultType={modalDefaultType}
        onClose={() => setModalOpen(false)}
        onCreated={() => {
          showToast("Contrat créé");
          load();
        }}
      />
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
  filtersBlock: { paddingHorizontal: spacing.lg, gap: spacing.xs, marginBottom: spacing.sm },
  filters: { flexDirection: "row", gap: spacing.xs, flexWrap: "wrap" },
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
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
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
  cardTop: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  cardNumber: { color: colors.onSurface, fontWeight: "800", fontSize: 14 },
  cardType: { color: colors.muted, fontSize: 12, marginTop: 2 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: "flex-start",
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeTxt: { fontSize: 11, fontWeight: "700" },
  mission: { color: colors.onSurface, fontWeight: "700", fontSize: 15, marginTop: 4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  metaTxt: { color: colors.onSurfaceTertiary, fontSize: 12 },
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
  viewBtn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandSecondary },
  viewBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 12 },
  regenBtn: { borderColor: colors.border, backgroundColor: "transparent" },
  regenBtnTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 12 },
  cancelBtn: { borderColor: colors.error, backgroundColor: colors.error + "10" },
  cancelBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
  deleteBtn: { borderColor: colors.error, backgroundColor: "transparent" },
  deleteBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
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
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  newBtnTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 12 },
  quickCreate: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    flexWrap: "wrap",
  },
  quickBtn: {
    flex: 1,
    minWidth: 150,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  quickBtnMission: {},
  quickBtnMad: {},
  quickBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 12 },
  numberRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  externalBadge: {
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
  externalBadgeTxt: { color: colors.brandPrimary, fontSize: 10, fontWeight: "800" },
});
