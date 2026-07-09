import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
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
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, API_BASE_URL, Application, Booking, Mission } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";
import { DateTimeField } from "@/src/components/DateTimeField";

type Full = Mission & {
  applications: Application[];
  bookings: Booking[];
};

const STATUSES = [
  { value: "open", label: "Ouvrir", icon: "checkmark-circle" as const, color: colors.success },
  { value: "suspended", label: "Suspendre", icon: "pause-circle" as const, color: colors.warning },
  { value: "closed", label: "Clôturer", icon: "close-circle" as const, color: colors.muted },
];

function durationLabel(start: string | Date, end: string | Date): string {
  const da = new Date(start);
  const db = new Date(end);
  const days = Math.max(0, Math.round((db.getTime() - da.getTime()) / 86400000)) + 1;
  if (days <= 1) return "1 jour";
  if (days < 7) return `${days} jours`;
  const weeks = Math.round(days / 7);
  if (weeks === 1) return "1 semaine";
  if (weeks < 4) return `${weeks} semaines`;
  const months = Math.round(days / 30);
  if (months === 1) return "1 mois";
  return `${months} mois`;
}

export default function AdminMissionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mission, setMission] = useState<Full | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [editingRate, setEditingRate] = useState(false);
  const [rateInput, setRateInput] = useState("");
  const [savingRate, setSavingRate] = useState(false);

  const [editingDates, setEditingDates] = useState(false);
  const [startPicked, setStartPicked] = useState<Date | null>(null);
  const [endPicked, setEndPicked] = useState<Date | null>(null);
  const [savingDates, setSavingDates] = useState(false);
  const [editingCount, setEditingCount] = useState(false);
  const [countInput, setCountInput] = useState("");
  const [savingCount, setSavingCount] = useState(false);
  const [processingAppId, setProcessingAppId] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedFlash, setCopiedFlash] = useState(false);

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

  const parseISODate = (input: string): Date | null => {
    // Kept for future backward compat, no longer used
    const t = input.trim();
    if (!t) return null;
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (iso) {
      const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00.000Z`);
      return isNaN(d.getTime()) ? null : d;
    }
    return null;
  };
  void parseISODate;

  const handleSaveDates = async () => {
    if (!mission) return;
    const s = startPicked;
    const e = endPicked;
    if (!s || !e) {
      showToast("Sélectionnez les deux dates");
      return;
    }
    if (e <= s) {
      showToast("La fin doit être après le début");
      return;
    }
    setSavingDates(true);
    try {
      await api(`/admin/missions/${mission.id}/dates`, {
        method: "PATCH",
        body: { start_date: s.toISOString(), end_date: e.toISOString() },
      });
      showToast("Dates mises à jour");
      setEditingDates(false);
      setStartPicked(null);
      setEndPicked(null);
      await load();
    } catch (err: any) {
      showToast(err.message || "Erreur");
    } finally {
      setSavingDates(false);
    }
  };

  const handleSaveCount = async () => {
    if (!mission) return;
    const n = parseInt(countInput.replace(/\D/g, ""), 10);
    if (!n || n < 1) {
      showToast("Nombre de postes invalide (min 1)");
      return;
    }
    if (n > 100) {
      showToast("Maximum 100 postes");
      return;
    }
    setSavingCount(true);
    try {
      await api(`/admin/missions/${mission.id}/count`, {
        method: "PATCH",
        body: { required_count: n },
      });
      showToast("Nombre de postes mis à jour");
      setEditingCount(false);
      setCountInput("");
      await load();
    } catch (err: any) {
      showToast(err.message || "Erreur");
    } finally {
      setSavingCount(false);
    }
  };

  const handleAcceptApplication = async (appId: string) => {
    if (processingAppId) return;
    setProcessingAppId(appId);
    try {
      await api(`/admin/applications/${appId}/accept`, { method: "POST" });
      showToast("Candidature acceptée : réservation créée");
      await load();
    } catch (err: any) {
      showToast(err.message || "Erreur");
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleRejectApplication = async (appId: string) => {
    if (processingAppId) return;
    setProcessingAppId(appId);
    try {
      await api(`/admin/applications/${appId}/reject`, { method: "POST" });
      showToast("Candidature rejetée");
      await load();
    } catch (err: any) {
      showToast(err.message || "Erreur");
    } finally {
      setProcessingAppId(null);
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

        {/* Edit dates button — explicit & always visible */}
        <Pressable
          testID="open-edit-dates-btn"
          onPress={() => {
            setStartPicked(new Date(mission.start_date));
            setEndPicked(new Date(mission.end_date));
            setEditingDates(true);
          }}
          style={styles.editRateRow}
        >
          <Ionicons name="calendar-outline" size={20} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.editRateLabel}>Modifier les dates / durée</Text>
            <Text style={styles.editRateValue}>
              {formatDateRange(mission.start_date, mission.end_date)}
            </Text>
          </View>
          <Ionicons name="create-outline" size={20} color={colors.brandPrimary} />
        </Pressable>

        {editingDates && (
          <View style={styles.editRateForm} testID="dates-edit-form">
            <Text style={styles.editRateFormLabel}>Nouvelles dates & horaires</Text>
            <DateTimeField
              testID="start-date-input"
              label="Début"
              value={startPicked}
              onChange={(d) => {
                setStartPicked(d);
                if (endPicked && endPicked <= d) {
                  setEndPicked(new Date(d.getTime() + 4 * 60 * 60 * 1000));
                }
              }}
              placeholder="Choisir date & heure"
            />
            <DateTimeField
              testID="end-date-input"
              label="Fin"
              value={endPicked}
              onChange={setEndPicked}
              minDate={startPicked || undefined}
              placeholder="Choisir date & heure"
            />
            <View style={[styles.editRateFormRow, { marginTop: spacing.md }]}>
              <Pressable
                testID="save-dates-btn"
                onPress={handleSaveDates}
                disabled={savingDates}
                style={[styles.editRateSave, savingDates && { opacity: 0.6 }, { flex: 1 }]}
              >
                <Text style={styles.editRateSaveTxt}>
                  {savingDates ? "..." : "Enregistrer les dates"}
                </Text>
              </Pressable>
              <Pressable
                testID="cancel-dates-btn"
                onPress={() => { setEditingDates(false); setStartPicked(null); setEndPicked(null); }}
                style={styles.editRateCancel}
              >
                <Ionicons name="close" size={18} color={colors.onSurface} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Modifier nombre de postes */}
        <Pressable
          testID="open-edit-count-btn"
          onPress={() => {
            setCountInput(String(mission.required_count || 1));
            setEditingCount(true);
          }}
          style={styles.editRateRow}
        >
          <Ionicons name="people-outline" size={20} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.editRateLabel}>Modifier le nombre de postes</Text>
            <Text style={styles.editRateValue}>{mission.required_count} poste{mission.required_count > 1 ? "s" : ""}</Text>
          </View>
          <Ionicons name="create-outline" size={20} color={colors.brandPrimary} />
        </Pressable>

        {editingCount && (
          <View style={styles.editRateForm} testID="count-edit-form">
            <Text style={styles.editRateFormLabel}>Nouveau nombre de postes</Text>
            <View style={styles.editRateFormRow}>
              <TextInput
                testID="count-input"
                value={countInput}
                onChangeText={setCountInput}
                keyboardType="number-pad"
                placeholder="1"
                placeholderTextColor={colors.muted}
                style={[styles.editRateInput, { flex: 1 }]}
              />
              <Pressable
                testID="save-count-btn"
                onPress={handleSaveCount}
                disabled={savingCount}
                style={[styles.editRateSave, savingCount && { opacity: 0.6 }]}
              >
                <Text style={styles.editRateSaveTxt}>
                  {savingCount ? "..." : "Enregistrer"}
                </Text>
              </Pressable>
              <Pressable
                testID="cancel-count-btn"
                onPress={() => { setEditingCount(false); setCountInput(""); }}
                style={styles.editRateCancel}
              >
                <Ionicons name="close" size={18} color={colors.onSurface} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Share public link */}
        <Pressable
          testID="share-mission-btn"
          onPress={() => {
            // Prefer window.location on web (matches whatever host the user
            // is browsing from) so shareable links open in the same origin.
            // On native (Expo Go / TestFlight) there is no window, so we fall
            // back to the deployed backend URL — which also serves the SPA.
            let origin = "";
            if (typeof window !== "undefined" && window.location) {
              origin = window.location.origin;
            }
            if (!origin) {
              origin = API_BASE_URL;
            }
            setShareUrl(`${origin}/m/${mission.id}`);
            setCopiedFlash(false);
          }}
          style={[styles.editRateRow, { borderColor: colors.brandPrimary, borderWidth: 1 }]}
        >
          <Ionicons name="share-social-outline" size={20} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.editRateLabel}>Partager cette mission</Text>
            <Text style={[styles.editRateValue, { color: colors.brandPrimary }]}>
              Lien public — accessible sans compte
            </Text>
          </View>
          <Ionicons name="arrow-forward" size={20} color={colors.brandPrimary} />
        </Pressable>

        {/* Info */}
        <View style={styles.infoGrid}>
          <InfoTile icon="location-outline" label="Lieu" value={mission.location} />
          <InfoTile
            icon="calendar-outline"
            label="Dates"
            value={formatDateRange(mission.start_date, mission.end_date)}
          />
          <InfoTile
            icon="time-outline"
            label="Durée"
            value={durationLabel(mission.start_date, mission.end_date)}
          />
          <InfoTile icon="people-outline" label="Postes" value={String(mission.required_count)} />
        </View>

        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.desc}>{mission.description}</Text>

        {/* Applications */}
        <Text style={styles.sectionTitle}>Candidatures ({mission.applications.length})</Text>
        {mission.applications.length === 0 ? (
          <Text style={styles.empty}>Aucune candidature.</Text>
        ) : (
          mission.applications.map((a) => {
            const isPending = a.status === "pending";
            const isProcessing = processingAppId === a.id;
            return (
              <View key={a.id} style={styles.appCard} testID={`adm-app-${a.id}`}>
                <Pressable
                  style={{ flex: 1 }}
                  onPress={() => router.push(`/admin-user/${a.candidate_id}`)}
                >
                  <Text style={styles.appName}>{a.candidate_name || a.candidate_email}</Text>
                  <Text style={styles.appMeta}>
                    {a.candidate_city || "—"} · {formatDateTime(a.created_at)}
                  </Text>
                </Pressable>
                {isPending ? (
                  <View style={styles.appActions}>
                    <Pressable
                      testID={`adm-app-accept-${a.id}`}
                      onPress={() => handleAcceptApplication(a.id)}
                      disabled={isProcessing}
                      style={[styles.appBtn, styles.appBtnAccept, isProcessing && { opacity: 0.5 }]}
                    >
                      {isProcessing ? (
                        <ActivityIndicator color={colors.onBrandPrimary} size="small" />
                      ) : (
                        <>
                          <Ionicons name="checkmark" size={14} color={colors.onBrandPrimary} />
                          <Text style={styles.appBtnAcceptTxt}>Accepter</Text>
                        </>
                      )}
                    </Pressable>
                    <Pressable
                      testID={`adm-app-reject-${a.id}`}
                      onPress={() => handleRejectApplication(a.id)}
                      disabled={isProcessing}
                      style={[styles.appBtn, styles.appBtnReject, isProcessing && { opacity: 0.5 }]}
                    >
                      <Ionicons name="close" size={14} color={colors.error} />
                      <Text style={styles.appBtnRejectTxt}>Rejeter</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={[
                    styles.statusMini,
                    a.status === "accepted" && { backgroundColor: colors.success + "22", color: colors.success },
                    a.status === "rejected" && { backgroundColor: colors.error + "22", color: colors.error },
                  ]}>{a.status}</Text>
                )}
              </View>
            );
          })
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

      {/* Share URL modal */}
      <Modal
        visible={!!shareUrl}
        animationType="fade"
        transparent
        onRequestClose={() => setShareUrl(null)}
      >
        <View style={styles.shareBackdrop}>
          <View style={styles.shareSheet}>
            <View style={styles.shareHeader}>
              <Text style={styles.shareTitle}>Partager la mission</Text>
              <Pressable onPress={() => setShareUrl(null)} testID="share-close">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            <Text style={styles.shareHint}>
              Copie ce lien puis colle-le dans un SMS, WhatsApp, e-mail…
              L&apos;intérimaire arrivera directement sur la fiche mission,
              sans avoir besoin de compte pour la consulter.
            </Text>
            <TextInput
              testID="share-url-input"
              value={shareUrl || ""}
              editable={false}
              selectTextOnFocus
              multiline
              style={styles.shareInput}
            />
            <View style={styles.shareActions}>
              <Pressable
                testID="share-copy-btn"
                onPress={async () => {
                  if (!shareUrl) return;
                  let ok = false;
                  // Modern async API first
                  try {
                    if (
                      typeof navigator !== "undefined" &&
                      (navigator as any).clipboard?.writeText
                    ) {
                      await (navigator as any).clipboard.writeText(shareUrl);
                      ok = true;
                    }
                  } catch {}
                  // Legacy fallback for iOS Safari / non-secure contexts
                  if (!ok && Platform.OS === "web" && typeof document !== "undefined") {
                    try {
                      const ta = document.createElement("textarea");
                      ta.value = shareUrl;
                      ta.style.position = "fixed";
                      ta.style.opacity = "0";
                      document.body.appendChild(ta);
                      ta.focus();
                      ta.select();
                      ok = document.execCommand("copy");
                      document.body.removeChild(ta);
                    } catch {}
                  }
                  if (ok) {
                    setCopiedFlash(true);
                    setTimeout(() => setCopiedFlash(false), 2000);
                  } else {
                    showToast(
                      "Copie manuelle : sélectionne le lien ci-dessus puis Cmd/Ctrl+C"
                    );
                  }
                }}
                style={[styles.shareBtn, styles.shareBtnPrimary]}
              >
                <Ionicons
                  name={copiedFlash ? "checkmark" : "copy-outline"}
                  size={16}
                  color={colors.onBrandPrimary}
                />
                <Text style={styles.shareBtnPrimaryTxt}>
                  {copiedFlash ? "Copié ✓" : "Copier le lien"}
                </Text>
              </Pressable>
              {Platform.OS === "web" && (
                <Pressable
                  testID="share-open-btn"
                  onPress={() => {
                    if (typeof window !== "undefined" && shareUrl) {
                      window.open(shareUrl, "_blank");
                    }
                  }}
                  style={[styles.shareBtn, styles.shareBtnSecondary]}
                >
                  <Ionicons name="open-outline" size={16} color={colors.onSurface} />
                  <Text style={styles.shareBtnSecondaryTxt}>Ouvrir</Text>
                </Pressable>
              )}
              {Platform.OS === "web" &&
                typeof navigator !== "undefined" &&
                (navigator as any).share && (
                  <Pressable
                    testID="share-native-btn"
                    onPress={async () => {
                      try {
                        await (navigator as any).share({
                          title: mission?.title,
                          text: `Mission ${mission?.title || ""}`,
                          url: shareUrl,
                        });
                      } catch {}
                    }}
                    style={[styles.shareBtn, styles.shareBtnSecondary]}
                  >
                    <Ionicons
                      name="share-social-outline"
                      size={16}
                      color={colors.onSurface}
                    />
                    <Text style={styles.shareBtnSecondaryTxt}>Partager…</Text>
                  </Pressable>
                )}
            </View>
          </View>
        </View>
      </Modal>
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
  dateInputCol: { gap: spacing.sm, marginTop: spacing.sm },
  dateInputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dateLabel: { color: colors.onSurfaceTertiary, fontWeight: "700", fontSize: 12, width: 50 },
  infoGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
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
  infoTile: {
    flexGrow: 1,
    flexBasis: "47%",
    minWidth: 130,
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

  // Share modal
  shareBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
  shareSheet: {
    width: "100%",
    maxWidth: 440,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  shareHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.sm,
  },
  shareTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  shareHint: { fontSize: 13, color: colors.onSurfaceTertiary, marginBottom: spacing.md, lineHeight: 18 },
  shareInput: {
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: 13,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    minHeight: 64,
    fontFamily: "monospace" as any,
  },
  shareActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
    flexWrap: "wrap",
  },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    flex: 1,
    minWidth: 130,
    justifyContent: "center",
  },
  shareBtnPrimary: { backgroundColor: colors.brandPrimary },
  shareBtnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  shareBtnSecondary: {
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shareBtnSecondaryTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },

  // Application accept/reject buttons
  appActions: { flexDirection: "row", gap: 6 },
  appBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.pill,
    minWidth: 84,
    justifyContent: "center",
  },
  appBtnAccept: { backgroundColor: colors.brandPrimary },
  appBtnAcceptTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 12 },
  appBtnReject: {
    backgroundColor: colors.error + "18",
    borderWidth: 1,
    borderColor: colors.error + "50",
  },
  appBtnRejectTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
});
