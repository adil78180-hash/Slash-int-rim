import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, Application, Mission } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatRate, netHourlyRate, estimateMissionSalary, formatEuros } from "@/src/utils/format";

export default function MissionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, commission, dailyHours } = useAuth();
  const isCompany = user?.role === "company";
  const [mission, setMission] = useState<Mission | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [myApplications, setMyApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [showApply, setShowApply] = useState(false);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const m = await api<Mission>(`/missions/${id}`);
      setMission(m);
      if (isCompany && m.company_id === user?.id) {
        const a = await api<Application[]>(`/missions/${id}/applications`);
        setApplications(a);
      } else if (!isCompany) {
        const apps = await api<Application[]>(`/applications/me`);
        setMyApplications(apps);
      }
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [id, isCompany, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const alreadyApplied = !isCompany && myApplications.some((a) => a.mission_id === id);

  const handleApply = async () => {
    setSubmitting(true);
    try {
      await api(`/missions/${id}/apply`, {
        method: "POST",
        body: { message: message || undefined },
      });
      setShowApply(false);
      setMessage("");
      setToast("Candidature envoyée !");
      await load();
      setTimeout(() => setToast(null), 2200);
    } catch (e: any) {
      setToast(e.message || "Erreur");
      setTimeout(() => setToast(null), 2500);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccept = async (appId: string) => {
    try {
      await api(`/applications/${appId}/accept`, { method: "POST" });
      setToast("Candidat réservé !");
      await load();
      setTimeout(() => setToast(null), 2200);
    } catch (e: any) {
      setToast(e.message || "Erreur");
      setTimeout(() => setToast(null), 2500);
    }
  };

  const handleReject = async (appId: string) => {
    try {
      await api(`/applications/${appId}/reject`, { method: "POST" });
      await load();
    } catch {}
  };

  if (loading || !mission) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  const isOwner = isCompany && mission.company_id === user?.id;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          Détails
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.heroBlock}>
          <View style={styles.sectorChip}>
            <Text style={styles.sectorChipTxt}>{mission.sector}</Text>
          </View>
          <Text style={styles.heroTitle} testID="mission-detail-title">
            {mission.title}
          </Text>
          {mission.company_name ? (
            <Text style={styles.companyTxt}>{mission.company_name}</Text>
          ) : null}
          <View style={styles.rateBlock}>
            <Text style={styles.rateValue}>
              {isCompany
                ? mission.hourly_rate.toFixed(2)
                : netHourlyRate(mission.hourly_rate, commission).toFixed(2)}{" "}
              €
            </Text>
            <Text style={styles.rateUnit}>
              / heure{isCompany ? " (votre tarif)" : " net estimé"}
            </Text>
          </View>
          {(() => {
            const est = estimateMissionSalary(
              mission.start_date,
              mission.end_date,
              mission.hourly_rate,
              commission,
              dailyHours,
            );
            if (est.hours <= 0) return null;
            const total = isCompany ? est.totalGross : est.totalNet;
            const label = isCompany ? "brut total" : "net total";
            return (
              <View style={styles.salaryCard} testID="mission-salary-card">
                <View style={styles.salaryRow}>
                  <Ionicons name="wallet-outline" size={18} color={colors.success} />
                  <Text style={styles.salaryTotal}>
                    ≈ {formatEuros(total)}
                  </Text>
                  <Text style={styles.salaryLabel}>{label}</Text>
                </View>
                <Text style={styles.salaryBreakdown}>
                  Estimation sur {est.hours}h ({Math.round(est.hours / dailyHours)} jours × {dailyHours}h)
                </Text>
              </View>
            );
          })()}
        </View>

        <View style={styles.infoGrid}>
          <InfoTile icon="location-outline" label="Lieu" value={mission.location} />
          <InfoTile
            icon="calendar-outline"
            label="Dates"
            value={formatDateRange(mission.start_date, mission.end_date)}
          />
          <InfoTile
            icon="people-outline"
            label="Postes"
            value={String(mission.required_count)}
          />
        </View>

        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.descTxt}>{mission.description}</Text>

        <Pressable
          testID="open-maps-btn"
          onPress={() => {
            const q = encodeURIComponent(mission.location);
            Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`);
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            backgroundColor: colors.surfaceSecondary,
            borderRadius: 12,
            padding: 14,
            borderWidth: 1,
            borderColor: colors.border,
            marginTop: 8,
          }}
        >
          <Ionicons name="map-outline" size={20} color={colors.brandPrimary} />
          <Text style={{ flex: 1, color: colors.onSurface, fontWeight: "700", fontSize: 14 }}>
            Ouvrir dans Maps
          </Text>
          <Ionicons name="open-outline" size={16} color={colors.muted} />
        </Pressable>

        {(mission as any).reference_contact ? (
          <View style={{
            backgroundColor: colors.brandSecondary,
            borderRadius: 12,
            padding: 14,
            borderLeftWidth: 3,
            borderLeftColor: colors.brandPrimary,
            marginTop: 8,
            gap: 4,
          }} testID="reference-contact">
            <Text style={{ color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 }}>
              En arrivant
            </Text>
            <Text style={{ color: colors.onSurface, fontSize: 14, fontWeight: "600" }}>
              {(mission as any).reference_contact}
            </Text>
          </View>
        ) : null}

        {mission.requirements && mission.requirements.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Prérequis</Text>
            {mission.requirements.map((r, i) => (
              <View key={i} style={styles.reqRow}>
                <Ionicons name="checkmark-circle" size={16} color={colors.brandPrimary} />
                <Text style={styles.reqTxt}>{r}</Text>
              </View>
            ))}
          </>
        )}

        {isOwner && (
          <>
            <Text style={styles.sectionTitle}>
              Candidatures ({applications.length})
            </Text>
            {applications.length === 0 ? (
              <Text style={styles.emptyTxt}>Aucune candidature pour le moment.</Text>
            ) : (
              applications.map((a) => (
                <View key={a.id} style={styles.appCard} testID={`detail-app-${a.id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.appName}>{a.candidate_name || a.candidate_email}</Text>
                    {a.candidate_city ? (
                      <Text style={styles.appMeta}>{a.candidate_city}</Text>
                    ) : null}
                    {a.candidate_skills.length > 0 && (
                      <View style={styles.skillsWrap}>
                        {a.candidate_skills.slice(0, 3).map((s, i) => (
                          <View key={i} style={styles.skillMini}>
                            <Text style={styles.skillMiniTxt}>{s}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                    {a.message ? (
                      <Text style={styles.appMessage} numberOfLines={2}>
                        "{a.message}"
                      </Text>
                    ) : null}
                  </View>
                  {a.status === "pending" ? (
                    <View style={styles.appActions}>
                      <Pressable
                        testID={`reject-${a.id}`}
                        onPress={() => handleReject(a.id)}
                        style={styles.rejectBtn}
                      >
                        <Ionicons name="close" size={18} color={colors.error} />
                      </Pressable>
                      <Pressable
                        testID={`accept-${a.id}`}
                        onPress={() => handleAccept(a.id)}
                        style={styles.acceptBtn}
                      >
                        <Ionicons name="checkmark" size={18} color={colors.onBrandPrimary} />
                        <Text style={styles.acceptBtnTxt}>Réserver</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.statusBadgeSm}>
                      <Text style={styles.statusTxt}>
                        {a.status === "accepted" ? "Réservé" : "Refusé"}
                      </Text>
                    </View>
                  )}
                </View>
              ))
            )}
          </>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {!isCompany && (
        <View style={styles.stickyCta}>
          {alreadyApplied ? (
            <View style={[styles.applyBtn, { backgroundColor: colors.surfaceTertiary }]}>
              <Ionicons name="checkmark-circle" size={20} color={colors.success} />
              <Text style={[styles.applyBtnTxt, { color: colors.onSurface }]}>
                Candidature envoyée
              </Text>
            </View>
          ) : (
            <Pressable
              testID="apply-button"
              style={styles.applyBtn}
              onPress={() => setShowApply(true)}
            >
              <Text style={styles.applyBtnTxt}>Candidater</Text>
            </Pressable>
          )}
        </View>
      )}

      {showApply && (
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.modalCenter}
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Postuler</Text>
                <Pressable testID="apply-close" onPress={() => setShowApply(false)}>
                  <Ionicons name="close" size={22} color={colors.onSurface} />
                </Pressable>
              </View>
              <Text style={styles.modalSub}>
                Ajoutez un message de motivation (optionnel)
              </Text>
              <TextInput
                testID="apply-message-input"
                value={message}
                onChangeText={setMessage}
                multiline
                placeholder="Bonjour, je suis disponible et motivé..."
                placeholderTextColor={colors.muted}
                style={styles.modalInput}
              />
              <Pressable
                testID="apply-confirm-btn"
                style={styles.applyBtn}
                onPress={handleApply}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.applyBtnTxt}>Envoyer ma candidature</Text>
                )}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      )}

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
      <Text style={styles.infoTileValue} numberOfLines={2}>
        {value}
      </Text>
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
  scroll: { padding: spacing.lg, gap: spacing.md },
  heroBlock: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectorChip: {
    alignSelf: "flex-start",
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  heroTitle: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 22 },
  companyTxt: { color: colors.brandTertiary, fontSize: 14 },
  rateBlock: { flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: spacing.sm },
  rateValue: { color: colors.onBrandPrimary, fontSize: 28, fontWeight: "800" },
  rateUnit: { color: colors.brandTertiary, fontSize: 14 },
  salaryCard: {
    backgroundColor: "rgba(255,255,255,0.92)",
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    gap: 2,
  },
  salaryRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  salaryTotal: { color: colors.success, fontSize: 18, fontWeight: "800" },
  salaryLabel: { color: colors.onSurfaceTertiary, fontSize: 13, fontWeight: "600" },
  salaryBreakdown: { color: colors.muted, fontSize: 11, marginLeft: 24 },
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
  infoTileValue: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  sectionTitle: { fontSize: 17, fontWeight: "700", color: colors.onSurface, marginTop: spacing.md },
  descTxt: { color: colors.onSurfaceTertiary, fontSize: 14, lineHeight: 21 },
  reqRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  reqTxt: { color: colors.onSurface, fontSize: 14 },
  appCard: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  appName: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  appMeta: { color: colors.muted, fontSize: 12 },
  appMessage: { color: colors.onSurfaceTertiary, fontSize: 12, fontStyle: "italic", marginTop: 4 },
  skillsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  skillMini: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  skillMiniTxt: { color: colors.onBrandSecondary, fontSize: 10, fontWeight: "600" },
  appActions: { gap: spacing.xs, alignItems: "flex-end" },
  acceptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  acceptBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 12 },
  rejectBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadgeSm: {
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  statusTxt: { color: colors.onSurfaceTertiary, fontSize: 11, fontWeight: "700" },
  emptyTxt: { color: colors.muted, fontSize: 14 },
  stickyCta: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: spacing.lg,
    backgroundColor: colors.surfaceSecondary,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  applyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  applyBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 15 },
  modalOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  modalCenter: { justifyContent: "flex-end" },
  modalCard: {
    backgroundColor: colors.surfaceSecondary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalTitle: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  modalSub: { color: colors.muted, fontSize: 13 },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    minHeight: 90,
    color: colors.onSurface,
    textAlignVertical: "top",
    fontSize: 14,
  },
  toast: {
    position: "absolute",
    bottom: 100,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
