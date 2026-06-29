import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Application, Booking, Mission } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";

type Full = Mission & {
  applications: Application[];
  bookings: Booking[];
};

const STATUSES = [
  { value: "open", label: "Ouvrir", icon: "checkmark-circle" as const, color: colors.success },
  { value: "suspended", label: "Suspendre", icon: "pause-circle" as const, color: colors.warning },
  { value: "closed", label: "Clôturer", icon: "close-circle" as const, color: colors.muted },
];

export default function AdminMissionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mission, setMission] = useState<Full | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [editingRate, setEditingRate] = useState(false);
  const [rateInput, setRateInput] = useState("");
  const [savingRate, setSavingRate] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const m = await api<Full>(`/admin/missions/${id}/full`);
      setMission(m);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2200);
  };

  const handleStatus = async (newStatus: string) => {
    if (!mission) return;
    try {
      await api(`/admin/missions/${mission.id}/status`, {
        method: "PATCH",
        body: { status: newStatus },
      });
      showToast("Statut mis à jour");
      await load();
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  const handleSaveRate = async () => {
    if (!mission) return;
    const v = parseFloat((rateInput || "").replace(",", "."));
    if (!isFinite(v) || v < 20) {
      showToast("Tarif minimum 20 €/h");
      return;
    }
    setSavingRate(true);
    try {
      await api(`/admin/missions/${mission.id}/rate`, {
        method: "PATCH",
        body: { hourly_rate: v },
      });
      showToast(`Tarif mis à jour : ${v.toFixed(2)} €/h`);
      setEditingRate(false);
      setRateInput("");
      await load();
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setSavingRate(false);
    }
  };

  if (loading || !mission) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  const statusColor =
    mission.status === "open"
      ? colors.success
      : mission.status === "suspended"
      ? colors.warning
      : colors.muted;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Détail mission</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View style={styles.sectorChip}>
              <Text style={styles.sectorChipTxt}>{mission.sector}</Text>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
              <Text style={styles.statusBadgeTxt}>
                {mission.status === "open" ? "Ouverte" : mission.status === "suspended" ? "Suspendue" : "Clôturée"}
              </Text>
            </View>
          </View>
          <Text style={styles.title} testID="mission-detail-title">
            {mission.title}
          </Text>
          {mission.company_name ? (
            <Text style={styles.company}>{mission.company_name}</Text>
          ) : null}
          <Text style={styles.rate}>{mission.hourly_rate.toFixed(2)} €/h</Text>
        </View>

        {/* Status actions */}
        <View style={styles.actionsRow}>
          {STATUSES.filter((s) => s.value !== mission.status).map((s) => (
            <Pressable
              key={s.value}
              testID={`set-status-${s.value}`}
              onPress={() => handleStatus(s.value)}
              style={[styles.statusBtn, { borderColor: s.color }]}
            >
              <Ionicons name={s.icon} size={18} color={s.color} />
              <Text style={[styles.statusBtnTxt, { color: s.color }]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Edit rate button — explicit & always visible */}
        <Pressable
          testID="open-edit-rate-btn"
          onPress={() => { setRateInput(mission.hourly_rate.toFixed(2)); setEditingRate(true); }}
          style={styles.editRateRow}
        >
          <Ionicons name="cash-outline" size={20} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.editRateLabel}>Modifier le tarif horaire</Text>
            <Text style={styles.editRateValue}>
              Actuel : {mission.hourly_rate.toFixed(2)} €/h
            </Text>
          </View>
          <Ionicons name="create-outline" size={20} color={colors.brandPrimary} />
        </Pressable>

        {editingRate && (
          <View style={styles.editRateForm} testID="rate-edit-form">
            <Text style={styles.editRateFormLabel}>Nouveau tarif (€/h, min 20)</Text>
            <View style={styles.editRateFormRow}>
              <TextInput
                testID="rate-input"
                value={rateInput}
                onChangeText={setRateInput}
                keyboardType="decimal-pad"
                placeholder={mission.hourly_rate.toFixed(2)}
                placeholderTextColor={colors.muted}
                style={styles.editRateInput}
                autoFocus
              />
              <Pressable
                testID="save-rate-btn"
                onPress={handleSaveRate}
                disabled={savingRate}
                style={[styles.editRateSave, savingRate && { opacity: 0.6 }]}
              >
                <Text style={styles.editRateSaveTxt}>
                  {savingRate ? "..." : "Enregistrer"}
                </Text>
              </Pressable>
              <Pressable
                testID="cancel-rate-btn"
                onPress={() => { setEditingRate(false); setRateInput(""); }}
                style={styles.editRateCancel}
              >
                <Ionicons name="close" size={18} color={colors.onSurface} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Info */}
        <View style={styles.infoGrid}>
          <InfoTile icon="location-outline" label="Lieu" value={mission.location} />
          <InfoTile icon="calendar-outline" label="Dates" value={formatDateRange(mission.start_date, mission.end_date)} />
          <InfoTile icon="people-outline" label="Postes" value={String(mission.required_count)} />
        </View>

        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.desc}>{mission.description}</Text>

        {/* Applications */}
        <Text style={styles.sectionTitle}>Candidatures ({mission.applications.length})</Text>
        {mission.applications.length === 0 ? (
          <Text style={styles.empty}>Aucune candidature.</Text>
        ) : (
          mission.applications.map((a) => (
            <View key={a.id} style={styles.appCard} testID={`adm-app-${a.id}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.appName}>{a.candidate_name || a.candidate_email}</Text>
                <Text style={styles.appMeta}>
                  {a.candidate_city || "—"} · {formatDateTime(a.created_at)}
                </Text>
              </View>
              <Text style={styles.statusMini}>{a.status}</Text>
            </View>
          ))
        )}

        {/* Bookings */}
        <Text style={styles.sectionTitle}>Réservations ({mission.bookings.length})</Text>
        {mission.bookings.length === 0 ? (
          <Text style={styles.empty}>Aucune réservation.</Text>
        ) : (
          mission.bookings.map((b) => (
            <View key={b.id} style={styles.appCard} testID={`adm-booking-${b.id}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.appName}>{b.candidate_name || "—"}</Text>
                <Text style={styles.appMeta}>
                  {formatDateRange(b.start_date, b.end_date)} · {b.hourly_rate.toFixed(2)} €/h
                </Text>
              </View>
              <Text style={[styles.statusMini, { backgroundColor: colors.success + "22", color: colors.success }]}>
                {b.status}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      {toast && (
        <View style={styles.toast} testID="toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

function InfoTile({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoTile}>
      <Ionicons name={icon} size={18} color={colors.brandPrimary} />
      <Text style={styles.infoTileLabel}>{label}</Text>
      <Text style={styles.infoTileValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  iconBtn: { padding: spacing.xs },
  headerTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.sm },
  hero: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectorChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
  title: { color: colors.onBrandPrimary, fontSize: 20, fontWeight: "800", marginTop: 4 },
  company: { color: colors.brandTertiary, fontSize: 13 },
  rate: { color: colors.onBrandPrimary, fontSize: 22, fontWeight: "800", marginTop: spacing.sm },
  rateEditRow: { marginTop: spacing.sm },
  rateUnit: { color: colors.brandTertiary, fontSize: 13, fontWeight: "600", fontStyle: "italic" },
  editRateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    marginTop: spacing.sm,
  },
  editRateLabel: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  editRateValue: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  editRateForm: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  editRateFormLabel: { fontSize: 12, color: colors.onSurfaceTertiary, marginBottom: spacing.xs },
  editRateFormRow: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  editRateInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: "700",
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  editRateSave: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  editRateSaveTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  editRateCancel: {
    width: 38, height: 38, borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center", justifyContent: "center",
  },
  actionsRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  statusBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: colors.surfaceSecondary,
  },
  statusBtnTxt: { fontWeight: "700", fontSize: 12 },
  infoGrid: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  infoTile: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoTileLabel: { color: colors.muted, fontSize: 11, marginTop: 2 },
  infoTileValue: { color: colors.onSurface, fontWeight: "700", fontSize: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface, marginTop: spacing.md },
  desc: { color: colors.onSurfaceTertiary, fontSize: 14, lineHeight: 21 },
  appCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  appName: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  appMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  statusMini: {
    color: colors.onSurfaceTertiary,
    fontSize: 11,
    fontWeight: "700",
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  empty: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  toast: {
    position: "absolute",
    bottom: 24,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
  appName: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  appMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  statusMini: {
    color: colors.onSurfaceTertiary,
    fontSize: 11,
    fontWeight: "700",
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  empty: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  toast: {
    position: "absolute",
    bottom: 24,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
