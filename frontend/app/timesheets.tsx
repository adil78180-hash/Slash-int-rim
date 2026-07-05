import { useCallback, useEffect, useMemo, useState } from "react";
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
import { api, Mission, loadToken } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatEuros } from "@/src/utils/format";

type Timesheet = {
  id: string;
  mission_id: string;
  mission_title?: string;
  company_id: string;
  company_name?: string;
  candidate_id: string;
  candidate_name?: string;
  week_start: string;
  hours_by_day: number[];
  total_hours: number;
  hourly_rate: number;
  estimated_gross: number;
  estimated_net: number;
  status: "draft" | "submitted" | "validated" | "contested";
  submitted_at?: string | null;
  validated_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
};

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function statusVisual(s: Timesheet["status"]) {
  switch (s) {
    case "validated":
      return { label: "Validé", bg: "#DCFCE7", fg: "#15803D", icon: "checkmark-circle" as const };
    case "submitted":
      return { label: "Soumis", bg: "#FEF3C7", fg: "#92400E", icon: "time-outline" as const };
    case "contested":
      return { label: "Contesté", bg: "#FEE2E2", fg: "#B91C1C", icon: "alert-circle" as const };
    default:
      return { label: "Brouillon", bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary, icon: "create-outline" as const };
  }
}

function mondayOf(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - dow);
  return d;
}

function fmtWeekRange(weekStart: string): string {
  const m = new Date(weekStart);
  const sun = new Date(m);
  sun.setDate(sun.getDate() + 6);
  return `${m.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })} - ${sun.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}`;
}

export default function TimesheetsScreen() {
  const { user, commission } = useAuth();
  const isCompany = user?.role === "company";
  const isAdmin = user?.role === "admin";
  const [items, setItems] = useState<Timesheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [editor, setEditor] = useState<{ ts: Timesheet | null; missionId: string; weekStart: Date } | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<Timesheet[]>("/timesheets/me");
      setItems(data);
      if (isCompany) {
        try {
          const all = await api<Mission[]>("/missions/mine/list");
          setMissions(all);
        } catch {}
      } else if (!isAdmin) {
        // Candidate: only missions they've been booked on
        try {
          const bookings = await api<Booking[]>("/bookings/me");
          const uniqIds = new Set<string>();
          const uniq: Mission[] = [];
          for (const b of bookings) {
            if (uniqIds.has(b.mission_id)) continue;
            uniqIds.add(b.mission_id);
            uniq.push({
              id: b.mission_id,
              title: b.mission_title,
              location: b.location,
              hourly_rate: b.hourly_rate,
              start_date: b.start_date,
              end_date: b.end_date,
              company_id: b.company_id,
              company_name: b.company_name ?? null,
              sector: "",
              description: "",
              required_count: 1,
              status: "open",
              created_at: b.created_at,
              accepted_count: 0,
              latitude: null,
              longitude: null,
              requirements: [],
              reference_contact: null,
            } as unknown as Mission);
          }
          setMissions(uniq);
        } catch {}
      } else {
        // Admin: all missions
        try {
          const all = await api<Mission[]>("/missions");
          setMissions(all);
        } catch {}
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, [isCompany, isAdmin]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const openNew = () => {
    setEditor({ ts: null, missionId: missions[0]?.id || "", weekStart: mondayOf(new Date()) });
  };

  const openEdit = (ts: Timesheet) => {
    setEditor({ ts, missionId: ts.mission_id, weekStart: new Date(ts.week_start) });
  };

  const submitTimesheet = async (id: string) => {
    try {
      await api(`/timesheets/${id}/submit`, { method: "POST" });
      await load();
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "");
    }
  };

  const validateTimesheet = async (id: string, status: "validated" | "contested") => {
    try {
      await api(`/timesheets/${id}/validate`, { method: "PATCH", body: { status } });
      await load();
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "");
    }
  };

  const confirmAndDeleteTimesheet = (item: Timesheet) => {
    if (!isAdmin) return;
    const label = `${item.mission_title || "Mission"} — semaine du ${new Date(item.week_start).toLocaleDateString("fr-FR")}`;
    const doDelete = async () => {
      try {
        await api(`/admin/timesheets/${item.id}`, { method: "DELETE" });
        await load();
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "");
      }
    };
    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(`Supprimer définitivement ce relevé ?\n\n${label}\n\nCette action est irréversible.`)
      ) {
        void doDelete();
      }
      return;
    }
    Alert.alert(
      "Supprimer ce relevé ?",
      `${label}\n\nCette action est irréversible.`,
      [
        { text: "Annuler", style: "cancel" },
        { text: "Supprimer", style: "destructive", onPress: () => { void doDelete(); } },
      ]
    );
  };

  // Aggregate stats
  const stats = useMemo(() => {
    const validated = items.filter((t) => t.status === "validated");
    const totalH = validated.reduce((a, b) => a + b.total_hours, 0);
    const totalNet = validated.reduce((a, b) => a + b.estimated_net, 0);
    const totalGross = validated.reduce((a, b) => a + b.estimated_gross, 0);
    return { count: validated.length, hours: totalH, net: totalNet, gross: totalGross };
  }, [items]);

  const exportCSV = async (month: string | null) => {
    if (!isAdmin) return;
    setExporting(true);
    try {
      const base = process.env.EXPO_PUBLIC_BACKEND_URL || "";
      const qs = new URLSearchParams();
      qs.set("status", "validated");
      if (month) qs.set("month", month);
      const url = `${base}/api/admin/export/timesheets?${qs.toString()}`;
      const token = await loadToken();
      const resp = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!resp.ok) throw new Error("Erreur d'export");
      if (Platform.OS === "web") {
        const blob = await resp.blob();
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `releves_${month || "tous"}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(dlUrl);
      } else {
        // Native: just alert URL for now (sharing requires extra deps)
        Alert.alert("Export prêt", `Téléchargement disponible via le web admin.`);
      }
    } catch (e: any) {
      Alert.alert("Erreur d'export", e.message || "");
    } finally {
      setExporting(false);
    }
  };

  const askExport = () => {
    const now = new Date();
    const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prev = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, "0")}`;
    if (Platform.OS === "web") {
      // Simple choice via confirm
      const choice = typeof window !== "undefined"
        // eslint-disable-next-line no-alert
        ? window.prompt(`Mois à exporter (YYYY-MM, vide = tout)\nCourant: ${cur}\nPrécédent: ${prev}`, cur)
        : null;
      if (choice === null) return; // canceled
      exportCSV(choice.trim() || null);
      return;
    }
    Alert.alert("Exporter CSV", "Choisir la période", [
      { text: "Mois courant", onPress: () => exportCSV(cur) },
      { text: "Mois précédent", onPress: () => exportCSV(prev) },
      { text: "Tous", onPress: () => exportCSV(null) },
      { text: "Annuler", style: "cancel" },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: true, title: "Relevés d'heures" }} />
      <View style={styles.headerBlock}>
        <View style={styles.statsRow}>
          <StatTile icon="time-outline" label="Heures validées" value={`${stats.hours.toFixed(1)}h`} />
          <StatTile icon="wallet-outline" label={isCompany ? "Brut total" : "Net total"} value={formatEuros(isCompany ? stats.gross : stats.net)} />
          <StatTile icon="checkmark-done" label="Semaines" value={String(stats.count)} />
        </View>
        {isAdmin && (
          <Pressable
            testID="export-csv-btn"
            onPress={askExport}
            disabled={exporting}
            style={[styles.exportBtn, exporting && { opacity: 0.6 }]}
          >
            {exporting ? (
              <ActivityIndicator color={colors.onBrandPrimary} />
            ) : (
              <>
                <Ionicons name="download" size={16} color={colors.onBrandPrimary} />
                <Text style={styles.exportTxt}>Exporter CSV (paie)</Text>
              </>
            )}
          </Pressable>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 32 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="document-text-outline" size={42} color={colors.muted} />
              <Text style={styles.emptyTxt}>
                {isCompany
                  ? "Aucun relevé d'heures à valider."
                  : "Aucun relevé saisi. Crée ta première semaine."}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const v = statusVisual(item.status);
            return (
              <Pressable
                testID={`ts-card-${item.id}`}
                style={styles.card}
                onPress={() => {
                  // Admin can always edit; candidate on non-validated; company can also open to view
                  if (isAdmin || (!isCompany && item.status !== "validated")) {
                    openEdit(item);
                  }
                }}
              >
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {item.mission_title || "Mission"}
                    </Text>
                    <Text style={styles.cardSub}>
                      {isCompany ? item.candidate_name : item.company_name}
                    </Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: v.bg }]}>
                    <Ionicons name={v.icon} size={11} color={v.fg} />
                    <Text style={[styles.statusTxt, { color: v.fg }]}>{v.label}</Text>
                  </View>
                </View>

                <Text style={styles.weekRange}>{fmtWeekRange(item.week_start)}</Text>

                <View style={styles.daysRow}>
                  {DAYS.map((d, i) => (
                    <View key={d} style={[styles.dayCell, item.hours_by_day[i] > 0 && styles.dayCellActive]}>
                      <Text style={[styles.dayLabel, item.hours_by_day[i] > 0 && { color: colors.onBrandPrimary }]}>{d}</Text>
                      <Text style={[styles.dayValue, item.hours_by_day[i] > 0 && { color: colors.onBrandPrimary }]}>
                        {item.hours_by_day[i]?.toFixed(1) || "0"}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={styles.cardFooter}>
                  <View>
                    <Text style={styles.totalHours}>{item.total_hours.toFixed(1)}h</Text>
                    <Text style={styles.totalLabel}>
                      ≈ {formatEuros(isCompany ? item.estimated_gross : item.estimated_net)} {isCompany ? "brut" : "net"}
                    </Text>
                  </View>
                  <View style={styles.actions}>
                    {!isCompany && item.status === "draft" && (
                      <Pressable
                        testID={`ts-submit-${item.id}`}
                        style={styles.btnPrimary}
                        onPress={() => submitTimesheet(item.id)}
                      >
                        <Ionicons name="paper-plane" size={14} color={colors.onBrandPrimary} />
                        <Text style={styles.btnPrimaryTxt}>Soumettre</Text>
                      </Pressable>
                    )}
                    {isCompany && item.status === "submitted" && (
                      <>
                        <Pressable
                          testID={`ts-validate-${item.id}`}
                          style={[styles.btnPrimary, { backgroundColor: "#16A34A" }]}
                          onPress={() => validateTimesheet(item.id, "validated")}
                        >
                          <Ionicons name="checkmark" size={14} color="#fff" />
                          <Text style={[styles.btnPrimaryTxt, { color: "#fff" }]}>Valider</Text>
                        </Pressable>
                        <Pressable
                          testID={`ts-contest-${item.id}`}
                          style={[styles.btnPrimary, { backgroundColor: "#FEE2E2" }]}
                          onPress={() => validateTimesheet(item.id, "contested")}
                        >
                          <Ionicons name="close" size={14} color="#B91C1C" />
                          <Text style={[styles.btnPrimaryTxt, { color: "#B91C1C" }]}>Contester</Text>
                        </Pressable>
                      </>
                    )}
                    {isAdmin && (
                      <Pressable
                        testID={`ts-delete-${item.id}`}
                        style={[styles.btnPrimary, { backgroundColor: colors.error + "18", borderWidth: 1, borderColor: colors.error + "60" }]}
                        onPress={(e) => {
                          e.stopPropagation();
                          confirmAndDeleteTimesheet(item);
                        }}
                      >
                        <Ionicons name="trash-outline" size={14} color={colors.error} />
                        <Text style={[styles.btnPrimaryTxt, { color: colors.error }]}>Supprimer</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {!isCompany && (
        <Pressable testID="ts-new-btn" style={styles.fab} onPress={openNew}>
          <Ionicons name="add" size={24} color={colors.onBrandPrimary} />
        </Pressable>
      )}

      <TimesheetEditor
        editor={editor}
        onClose={() => setEditor(null)}
        onSaved={async () => { setEditor(null); await load(); }}
        missions={missions}
        allTimesheets={items}
      />
    </SafeAreaView>
  );
}

function StatTile({ icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <View style={styles.statTile}>
      <Ionicons name={icon} size={18} color={colors.brandPrimary} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function TimesheetEditor({ editor, onClose, onSaved, missions, allTimesheets }: {
  editor: { ts: Timesheet | null; missionId: string; weekStart: Date } | null;
  onClose: () => void;
  onSaved: () => void;
  missions: Mission[];
  allTimesheets: Timesheet[];
}) {
  const [hours, setHours] = useState<string[]>(["", "", "", "", "", "", ""]);
  const [missionId, setMissionId] = useState("");
  const [notes, setNotes] = useState("");
  const [weekStart, setWeekStart] = useState<Date>(new Date());
  const [saving, setSaving] = useState(false);

  const isSameMonday = (a: Date, b: Date) => {
    const ma = mondayOf(a);
    const mb = mondayOf(b);
    return ma.getTime() === mb.getTime();
  };

  // Find existing timesheet in cache for (mission, week)
  const existingForCurrent = useMemo(() => {
    if (!missionId) return null;
    return (
      allTimesheets.find(
        (t) => t.mission_id === missionId && isSameMonday(new Date(t.week_start), weekStart)
      ) || null
    );
  }, [missionId, weekStart, allTimesheets]);

  // Initialize on open
  useEffect(() => {
    if (editor) {
      const ts = editor.ts;
      setHours((ts?.hours_by_day || [0, 0, 0, 0, 0, 0, 0]).map((h) => (h ? h.toString() : "")));
      setMissionId(editor.missionId);
      setNotes(ts?.notes || "");
      setWeekStart(mondayOf(editor.weekStart));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // When user navigates weeks/missions, load matching existing timesheet if any
  useEffect(() => {
    if (!editor) return;
    if (existingForCurrent) {
      setHours(existingForCurrent.hours_by_day.map((h) => (h ? h.toString() : "")));
      setNotes(existingForCurrent.notes || "");
    } else {
      setHours(["", "", "", "", "", "", ""]);
      setNotes("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missionId, weekStart]);

  if (!editor) return null;
  const total = hours.reduce((a, b) => a + (parseFloat(b.replace(",", ".")) || 0), 0);
  const isValidated = existingForCurrent?.status === "validated";
  const isSubmitted = existingForCurrent?.status === "submitted";
  const readOnly = isValidated; // Cannot modify validated timesheets from candidate side

  const shiftWeek = (delta: number) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7 * delta);
    setWeekStart(mondayOf(d));
  };

  const isCurrentWeek = isSameMonday(weekStart, new Date());
  const isFutureWeek = mondayOf(weekStart).getTime() > mondayOf(new Date()).getTime();

  const save = async () => {
    const hbd = hours.map((h) => parseFloat(h.replace(",", ".")) || 0);
    if (!missionId) {
      Alert.alert("Sélectionne une mission");
      return;
    }
    if (hbd.every((h) => h === 0)) {
      Alert.alert("Saisis au moins une heure");
      return;
    }
    if (isFutureWeek) {
      Alert.alert("Impossible", "Vous ne pouvez pas déclarer d'heures dans le futur.");
      return;
    }
    setSaving(true);
    try {
      await api("/timesheets", {
        method: "POST",
        body: {
          mission_id: missionId,
          week_start: weekStart.toISOString(),
          hours_by_day: hbd,
          notes: notes || null,
        },
      });
      onSaved();
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!editor} animationType="slide" onRequestClose={onClose} transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>
                {existingForCurrent ? "Modifier le relevé" : "Nouveau relevé"}
              </Text>
              {existingForCurrent && (
                <Text style={styles.modalSubtitle}>
                  Statut :{" "}
                  {isValidated
                    ? "✅ Validé (lecture seule)"
                    : isSubmitted
                    ? "⏳ Soumis (en attente de validation)"
                    : "📝 Brouillon"}
                </Text>
              )}
            </View>
            <Pressable onPress={onClose} testID="ts-close">
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}>
            {/* Week navigation */}
            <View style={styles.weekNav}>
              <Pressable
                testID="ts-prev-week"
                onPress={() => shiftWeek(-1)}
                style={styles.weekNavBtn}
              >
                <Ionicons name="chevron-back" size={20} color={colors.onSurface} />
              </Pressable>
              <View style={styles.weekNavCenter}>
                <Text style={styles.weekNavLabel}>Semaine du</Text>
                <Text style={styles.weekNavValue}>{fmtWeekRange(weekStart.toISOString())}</Text>
                {isCurrentWeek && <Text style={styles.weekNavTag}>Semaine en cours</Text>}
                {isFutureWeek && <Text style={[styles.weekNavTag, { color: colors.error }]}>Semaine future</Text>}
              </View>
              <Pressable
                testID="ts-next-week"
                onPress={() => shiftWeek(1)}
                style={styles.weekNavBtn}
              >
                <Ionicons name="chevron-forward" size={20} color={colors.onSurface} />
              </Pressable>
            </View>

            {!isCurrentWeek && (
              <Pressable
                testID="ts-goto-today"
                onPress={() => setWeekStart(mondayOf(new Date()))}
                style={styles.todayBtn}
              >
                <Ionicons name="today-outline" size={14} color={colors.brandPrimary} />
                <Text style={styles.todayBtnTxt}>Revenir à la semaine en cours</Text>
              </Pressable>
            )}

            <Text style={styles.label}>Mission</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: "row" }}>
              {missions.length === 0 ? (
                <Text style={styles.muted}>Aucune mission disponible</Text>
              ) : (
                missions.map((m) => (
                  <Pressable
                    key={m.id}
                    testID={`ts-mission-${m.id}`}
                    onPress={() => setMissionId(m.id)}
                    style={[styles.missionChip, missionId === m.id && styles.missionChipActive]}
                  >
                    <Text style={[styles.missionChipTxt, missionId === m.id && { color: colors.onBrandPrimary }]} numberOfLines={1}>
                      {m.title}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>

            <Text style={styles.label}>Heures par jour</Text>
            <View style={styles.editDays}>
              {DAYS.map((d, i) => (
                <View key={d} style={styles.editDayCol}>
                  <Text style={styles.editDayLabel}>{d}</Text>
                  <TextInput
                    testID={`ts-input-${i}`}
                    value={hours[i]}
                    onChangeText={(v) => {
                      if (readOnly) return;
                      const arr = [...hours];
                      arr[i] = v;
                      setHours(arr);
                    }}
                    editable={!readOnly}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={colors.muted}
                    style={[styles.editDayInput, readOnly && { backgroundColor: colors.surfaceTertiary }]}
                  />
                </View>
              ))}
            </View>

            <View style={styles.totalBox}>
              <Text style={styles.totalLabel2}>Total semaine</Text>
              <Text style={styles.totalValue}>{total.toFixed(1)}h</Text>
            </View>

            <Text style={styles.label}>Notes (optionnel)</Text>
            <TextInput
              value={notes}
              onChangeText={(v) => { if (!readOnly) setNotes(v); }}
              editable={!readOnly}
              placeholder="Ex : 1h sup mardi, journée écourtée vendredi…"
              placeholderTextColor={colors.muted}
              multiline
              style={[styles.notesInput, readOnly && { backgroundColor: colors.surfaceTertiary }]}
            />

            {isSubmitted && (
              <View style={styles.warnBox}>
                <Ionicons name="information-circle" size={16} color={colors.warning} />
                <Text style={styles.warnBoxTxt}>
                  Ce relevé a déjà été soumis. Vous pouvez encore le modifier tant qu&apos;il n&apos;est pas validé.
                </Text>
              </View>
            )}
            {isValidated && (
              <View style={styles.warnBox}>
                <Ionicons name="lock-closed" size={16} color={colors.success} />
                <Text style={styles.warnBoxTxt}>
                  Ce relevé a été validé. Pour le modifier, contactez un administrateur.
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.modalFooter}>
            <Pressable style={styles.btnCancel} onPress={onClose}>
              <Text style={styles.btnCancelTxt}>Fermer</Text>
            </Pressable>
            {!readOnly && (
              <Pressable testID="ts-save-btn" style={[styles.btnPrimary, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
                {saving ? <ActivityIndicator color={colors.onBrandPrimary} /> : (
                  <>
                    <Ionicons name="save" size={16} color={colors.onBrandPrimary} />
                    <Text style={styles.btnPrimaryTxt}>Enregistrer</Text>
                  </>
                )}
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  headerBlock: { padding: spacing.md, gap: spacing.sm },
  statsRow: { flexDirection: "row", gap: spacing.sm },
  statTile: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    alignItems: "flex-start",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statValue: { fontWeight: "800", fontSize: 15, color: colors.onSurface },
  statLabel: { color: colors.muted, fontSize: 10 },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 10,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  exportTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 13 },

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
  cardTitle: { fontWeight: "800", fontSize: 15, color: colors.onSurface },
  cardSub: { color: colors.muted, fontSize: 12, marginTop: 1 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusTxt: { fontSize: 11, fontWeight: "700" },
  weekRange: { color: colors.onSurfaceTertiary, fontSize: 12, fontWeight: "600" },

  daysRow: { flexDirection: "row", gap: 4 },
  dayCell: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
  },
  dayCellActive: { backgroundColor: colors.brandPrimary },
  dayLabel: { fontSize: 10, color: colors.muted, fontWeight: "700" },
  dayValue: { fontSize: 12, color: colors.onSurface, fontWeight: "700" },

  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  totalHours: { fontWeight: "800", fontSize: 18, color: colors.onSurface },
  totalLabel: { fontSize: 11, color: colors.success, fontWeight: "700" },

  actions: { flexDirection: "row", gap: 6 },
  btnPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 12 },

  fab: {
    position: "absolute",
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowOffset: { width: 0, height: 4 },
        shadowRadius: 8,
      },
      web: { boxShadow: "0 4px 8px rgba(0,0,0,0.25)" } as any,
      default: {},
    }),
  },

  // Editor
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  modalTitle: { fontWeight: "800", fontSize: 16, color: colors.onSurface },
  modalSubtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  weekNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  weekNavBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  weekNavCenter: { alignItems: "center", flex: 1, gap: 2 },
  weekNavLabel: { fontSize: 10, color: colors.muted, textTransform: "uppercase", fontWeight: "700" },
  weekNavValue: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  weekNavTag: { fontSize: 10, color: colors.success, fontWeight: "700", marginTop: 1 },
  todayBtn: {
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSecondary,
  },
  todayBtnTxt: { color: colors.onBrandSecondary, fontSize: 12, fontWeight: "700" },
  warnBox: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
    borderLeftWidth: 3,
    borderLeftColor: colors.warning,
  },
  warnBoxTxt: { flex: 1, fontSize: 12, color: colors.onSurfaceTertiary, lineHeight: 16 },
  modalFooter: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    paddingBottom: Platform.OS === "ios" ? 32 : spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  btnCancel: {
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
  },
  btnCancelTxt: { fontWeight: "700", color: colors.onSurface },
  label: { fontWeight: "700", color: colors.onSurfaceTertiary, fontSize: 12 },
  muted: { color: colors.muted, fontSize: 13 },

  missionChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    marginRight: 6,
    maxWidth: 200,
  },
  missionChipActive: { backgroundColor: colors.brandPrimary },
  missionChipTxt: { fontSize: 12, fontWeight: "700", color: colors.onSurface },

  editDays: { flexDirection: "row", gap: 4 },
  editDayCol: { flex: 1, alignItems: "center", gap: 2 },
  editDayLabel: { fontSize: 11, fontWeight: "700", color: colors.muted },
  editDayInput: {
    width: "100%",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 8,
    textAlign: "center",
    color: colors.onSurface,
    fontWeight: "700",
  },
  totalBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: colors.brandSecondary,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  totalLabel2: { color: colors.onBrandSecondary, fontWeight: "700" },
  totalValue: { color: colors.onBrandSecondary, fontWeight: "800", fontSize: 16 },
  notesInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    minHeight: 60,
    color: colors.onSurface,
    textAlignVertical: "top",
  },
});
