import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, API_BASE_URL, loadToken } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateTime } from "@/src/utils/format";

type Sector = { id: string; name: string };
type Log = {
  id: string;
  action: string;
  actor_id?: string | null;
  target_type?: string | null;
  target_id?: string | null;
  meta?: any;
  created_at: string;
  actor?: { email?: string | null; role?: string | null; name?: string | null } | null;
};

const BASE = API_BASE_URL;

export default function AdminMore() {
  const { signOut, commission, dailyHours, weeklyHours, refreshCommission } = useAuth();
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [newSector, setNewSector] = useState("");
  const [logs, setLogs] = useState<Log[]>([]);
  const [coefInput, setCoefInput] = useState<string>("");
  const [savingCoef, setSavingCoef] = useState(false);
  const [dailyInput, setDailyInput] = useState<string>("");
  const [weeklyInput, setWeeklyInput] = useState<string>("");
  const [savingHours, setSavingHours] = useState(false);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([
        api<{ items: Sector[] }>("/admin/sectors"),
        api<{ items: Log[] }>("/admin/logs?limit=30"),
      ]);
      setSectors(s.items);
      setLogs(l.items);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const handleAddSector = async () => {
    if (!newSector.trim()) return;
    setAdding(true);
    try {
      await api("/admin/sectors", { method: "POST", body: { name: newSector.trim() } });
      setNewSector("");
      await load();
      showToast("Secteur ajouté");
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteSector = async (name: string) => {
    try {
      await api(`/admin/sectors/${encodeURIComponent(name)}`, { method: "DELETE" });
      await load();
      showToast("Supprimé");
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  const handleExport = async (kind: "users" | "missions" | "bookings") => {
    try {
      const token = await loadToken();
      const url = `${BASE}/api/admin/export/${kind}`;
      if (Platform.OS === "web") {
        // download via auth-aware fetch
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        const blob = await res.blob();
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `${kind}.csv`;
        a.click();
        URL.revokeObjectURL(dlUrl);
        showToast("Export téléchargé");
      } else {
        // open in browser (will need auth header... fallback: just show toast)
        await Linking.openURL(`${url}?t=${token}`);
        showToast("Ouverture du fichier...");
      }
    } catch (e: any) {
      showToast(e.message || "Erreur export");
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/login");
  };

  const actionLabel = (a: string): string => {
    const map: Record<string, string> = {
      "user.register": "Inscription",
      "user.login": "Connexion",
      "mission.create": "Mission créée",
      "application.create": "Candidature envoyée",
      "application.reject": "Candidature refusée",
      "booking.create": "Réservation créée",
      "admin.user.toggle_active": "Utilisateur (dés)activé",
      "admin.user.promote": "Promotion admin",
      "admin.mission.status": "Statut mission",
      "admin.sector.add": "Secteur ajouté",
      "admin.sector.delete": "Secteur supprimé",
    };
    return map[a] || a;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Outils admin</Text>

        <Pressable
          testID="admin-stripe-shortcut"
          onPress={() => router.push("/admin-stripe")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#635BFF" }]}>
            <Ionicons name="card" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Paiements Stripe</Text>
            <Text style={styles.shortcutSub}>
              Suivi des paiements en carte / SEPA effectués par les entreprises
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-sync-shortcut"
          onPress={() => router.push("/admin-sync")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#8B5CF6" }]}>
            <Ionicons name="cloud-download" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Synchronisation preview → prod</Text>
            <Text style={styles.shortcutSub}>
              Importer les données d&apos;un autre environnement en 1 clic
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-advances-shortcut"
          onPress={() => router.push("/admin-advances")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#16A34A" }]}>
            <Ionicons name="wallet" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Demandes d&apos;acompte</Text>
            <Text style={styles.shortcutSub}>
              Approuver / refuser / marquer payées les avances aux intérimaires
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-timesheets-shortcut"
          onPress={() => router.push("/timesheets")}
          style={styles.shortcutCard}
        >
          <View style={styles.shortcutIcon}>
            <Ionicons name="time" size={22} color={colors.onBrandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Relevés d&apos;heures</Text>
            <Text style={styles.shortcutSub}>
              Voir et valider tous les relevés candidats / entreprises
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-bookings-shortcut"
          onPress={() => router.push("/admin-bookings")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#F97316" }]}>
            <Ionicons name="calendar" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Réservations</Text>
            <Text style={styles.shortcutSub}>
              Voir toutes les réservations et annuler si besoin
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-contracts-shortcut"
          onPress={() => router.push("/admin-contracts")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#111" }]}>
            <Ionicons name="document-text" size={22} color={colors.brandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Contrats</Text>
            <Text style={styles.shortcutSub}>
              Suivi des contrats mission & mise à disposition (PDF, signatures)
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-invoices-shortcut"
          onPress={() => router.push("/invoices")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#16A34A" }]}>
            <Ionicons name="receipt" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Factures</Text>
            <Text style={styles.shortcutSub}>
              Générer, émettre et suivre les factures entreprises
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Pressable
          testID="admin-billing-settings-shortcut"
          onPress={() => router.push("/billing-settings")}
          style={styles.shortcutCard}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: "#0EA5E9" }]}>
            <Ionicons name="document-text" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shortcutTitle}>Mentions légales facture</Text>
            <Text style={styles.shortcutSub}>
              SIRET, TVA, RIB, lien GoCardless, clause de pénalités…
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        {/* Commission coefficient */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Coefficient de commission</Text>
          <Text style={styles.sectionSub}>
            Applique aux taux horaires entreprise pour calculer le net candidat.
            Net candidat ≈ (Tarif entreprise ÷ coefficient) × 0,78.
          </Text>
          <Text style={styles.label}>Coefficient (1.0 – 5.0)</Text>
          <View style={styles.coefRow}>
            <TextInput
              testID="coef-input"
              value={coefInput || commission.toFixed(2)}
              onChangeText={setCoefInput}
              keyboardType="decimal-pad"
              placeholder="1.70"
              placeholderTextColor={colors.muted}
              style={[styles.sectorInput, { flex: 1 }]}
            />
            <Pressable
              testID="save-coef-btn"
              onPress={async () => {
                const v = parseFloat((coefInput || "").replace(",", "."));
                if (!isFinite(v) || v < 1 || v > 5) {
                  showToast("Valeur invalide (1.0 – 5.0)");
                  return;
                }
                setSavingCoef(true);
                try {
                  await api("/admin/settings", { method: "PATCH", body: { commission_coefficient: v } });
                  await refreshCommission();
                  setCoefInput("");
                  showToast(`Coefficient mis à jour : ${v.toFixed(2)}`);
                } catch (e: any) {
                  showToast(e.message || "Erreur");
                } finally {
                  setSavingCoef(false);
                }
              }}
              style={[styles.addBtn, savingCoef && { opacity: 0.6 }]}
              disabled={savingCoef}
            >
              {savingCoef ? (
                <ActivityIndicator color={colors.onBrandPrimary} />
              ) : (
                <Ionicons name="checkmark" size={20} color={colors.onBrandPrimary} />
              )}
            </Pressable>
          </View>
          <Text style={styles.hint}>
            Actuel : <Text style={{ fontWeight: "700", color: colors.onSurface }}>{commission.toFixed(2)}</Text>
            {" · "}Ex : tarif entreprise 20 €/h → candidat brut ≈ {(20 / commission).toFixed(2)} €/h, net ≈ {((20 / commission) * 0.78).toFixed(2)} €/h
          </Text>
        </View>

        {/* Working hours config */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Heures de travail (estimations salaire)</Text>
          <Text style={styles.sectionSub}>
            Base utilisée pour estimer le salaire total d&apos;une mission affiché aux candidats.
            Recommandé : 7h/jour, 35h/semaine (intérim France standard).
          </Text>

          <View style={styles.hoursRow}>
            <View style={styles.hoursCol}>
              <Text style={styles.label}>Heures / jour (1–12)</Text>
              <TextInput
                testID="daily-hours-input"
                value={dailyInput || dailyHours.toFixed(1)}
                onChangeText={setDailyInput}
                keyboardType="decimal-pad"
                placeholder="7"
                placeholderTextColor={colors.muted}
                style={styles.sectorInput}
              />
            </View>
            <View style={styles.hoursCol}>
              <Text style={styles.label}>Heures / semaine (1–60)</Text>
              <TextInput
                testID="weekly-hours-input"
                value={weeklyInput || weeklyHours.toFixed(1)}
                onChangeText={setWeeklyInput}
                keyboardType="decimal-pad"
                placeholder="35"
                placeholderTextColor={colors.muted}
                style={styles.sectorInput}
              />
            </View>
          </View>

          <View style={styles.hoursPresets}>
            <Text style={styles.hint}>Préréglages :</Text>
            <Pressable
              testID="preset-35h"
              onPress={() => { setDailyInput("7"); setWeeklyInput("35"); }}
              style={styles.presetChip}
            >
              <Text style={styles.presetTxt}>7h/j · 35h/sem</Text>
            </Pressable>
            <Pressable
              testID="preset-39h"
              onPress={() => { setDailyInput("8"); setWeeklyInput("39"); }}
              style={styles.presetChip}
            >
              <Text style={styles.presetTxt}>8h/j · 39h/sem</Text>
            </Pressable>
            <Pressable
              testID="preset-40h"
              onPress={() => { setDailyInput("8"); setWeeklyInput("40"); }}
              style={styles.presetChip}
            >
              <Text style={styles.presetTxt}>8h/j · 40h/sem</Text>
            </Pressable>
          </View>

          <Pressable
            testID="save-hours-btn"
            onPress={async () => {
              const dh = parseFloat((dailyInput || String(dailyHours)).replace(",", "."));
              const wh = parseFloat((weeklyInput || String(weeklyHours)).replace(",", "."));
              if (!isFinite(dh) || dh < 1 || dh > 12) {
                showToast("Heures/jour invalides (1–12)");
                return;
              }
              if (!isFinite(wh) || wh < 1 || wh > 60) {
                showToast("Heures/semaine invalides (1–60)");
                return;
              }
              setSavingHours(true);
              try {
                await api("/admin/settings", {
                  method: "PATCH",
                  body: { daily_hours: dh, weekly_hours: wh },
                });
                await refreshCommission();
                setDailyInput("");
                setWeeklyInput("");
                showToast(`Mis à jour : ${dh}h/j · ${wh}h/sem`);
              } catch (e: any) {
                showToast(e.message || "Erreur");
              } finally {
                setSavingHours(false);
              }
            }}
            style={[styles.saveHoursBtn, savingHours && { opacity: 0.6 }]}
            disabled={savingHours}
          >
            {savingHours ? (
              <ActivityIndicator color={colors.onBrandPrimary} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={18} color={colors.onBrandPrimary} />
                <Text style={styles.saveHoursTxt}>Enregistrer les heures</Text>
              </>
            )}
          </Pressable>

          <Text style={styles.hint}>
            Actuel : <Text style={{ fontWeight: "700", color: colors.onSurface }}>
              {dailyHours}h / jour · {weeklyHours}h / semaine
            </Text>
          </Text>
        </View>

        {/* Exports */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Exports CSV</Text>
          <View style={styles.exportRow}>
            <Pressable
              testID="export-users-btn"
              style={styles.exportBtn}
              onPress={() => handleExport("users")}
            >
              <Ionicons name="people" size={18} color={colors.brandPrimary} />
              <Text style={styles.exportTxt}>Utilisateurs</Text>
            </Pressable>
            <Pressable
              testID="export-missions-btn"
              style={styles.exportBtn}
              onPress={() => handleExport("missions")}
            >
              <Ionicons name="briefcase" size={18} color={colors.brandPrimary} />
              <Text style={styles.exportTxt}>Missions</Text>
            </Pressable>
            <Pressable
              testID="export-bookings-btn"
              style={styles.exportBtn}
              onPress={() => handleExport("bookings")}
            >
              <Ionicons name="calendar" size={18} color={colors.brandPrimary} />
              <Text style={styles.exportTxt}>Réservations</Text>
            </Pressable>
          </View>
        </View>

        {/* Sectors */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Secteurs gérés</Text>
          <Text style={styles.sectionSub}>
            Ajoutez vos propres secteurs métier pour cette agence.
          </Text>
          <View style={styles.sectorAddRow}>
            <TextInput
              testID="new-sector-input"
              value={newSector}
              onChangeText={setNewSector}
              placeholder="Ex: Aéronautique"
              placeholderTextColor={colors.muted}
              style={styles.sectorInput}
            />
            <Pressable
              testID="add-sector-btn"
              onPress={handleAddSector}
              style={[styles.addBtn, (!newSector.trim() || adding) && { opacity: 0.6 }]}
              disabled={adding || !newSector.trim()}
            >
              {adding ? (
                <ActivityIndicator color={colors.onBrandPrimary} />
              ) : (
                <Ionicons name="add" size={20} color={colors.onBrandPrimary} />
              )}
            </Pressable>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.md }} />
          ) : sectors.length === 0 ? (
            <Text style={styles.muted}>
              Aucun secteur personnalisé. Les secteurs par défaut sont utilisés.
            </Text>
          ) : (
            <View style={styles.sectorList}>
              {sectors.map((s) => (
                <View key={s.id} style={styles.sectorRow} testID={`sector-${s.name}`}>
                  <Text style={styles.sectorName}>{s.name}</Text>
                  <Pressable
                    testID={`delete-sector-${s.name}`}
                    onPress={() => handleDeleteSector(s.name)}
                    style={styles.deleteBtn}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.error} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Logs */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Journal d&apos;activité</Text>
          {logs.length === 0 ? (
            <Text style={styles.muted}>Aucune activité récente.</Text>
          ) : (
            logs.map((l) => (
              <View key={l.id} style={styles.logRow} testID={`log-${l.id}`}>
                <View style={styles.logIcon}>
                  <Ionicons name="ellipse" size={8} color={colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.logAction}>{actionLabel(l.action)}</Text>
                  <Text style={styles.logActor}>
                    {l.actor?.name || l.actor?.email || "—"}
                    {l.actor?.role ? ` · ${l.actor.role}` : ""}
                  </Text>
                  <Text style={styles.logTime}>{formatDateTime(l.created_at)}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        <Pressable
          testID="admin-signout-btn"
          style={styles.logoutBtn}
          onPress={handleSignOut}
        >
          <Ionicons name="log-out-outline" size={18} color={colors.error} />
          <Text style={styles.logoutTxt}>Se déconnecter</Text>
        </Pressable>
      </ScrollView>

      {toast && (
        <View style={styles.toast} testID="toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  title: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  section: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  sectionSub: { fontSize: 12, color: colors.muted },
  exportRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  exportBtn: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
  },
  exportTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12 },
  sectorAddRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  sectorInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  addBtn: {
    width: 44,
    height: 44,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  sectorList: { gap: spacing.xs, marginTop: spacing.sm },
  sectorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectorName: { color: colors.onSurface, fontSize: 14, fontWeight: "600" },
  deleteBtn: { padding: 6 },
  muted: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  logRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  logIcon: { width: 20, alignItems: "center", paddingTop: 6 },
  logAction: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  logActor: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  logTime: { color: colors.muted, fontSize: 11, marginTop: 2 },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.error,
  },
  logoutTxt: { color: colors.error, fontWeight: "700", fontSize: 14 },
  toast: {
    position: "absolute",
    bottom: 80,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
  label: { fontSize: 12, color: colors.onSurfaceTertiary, marginTop: spacing.sm },
  hint: { fontSize: 11, color: colors.muted, marginTop: 6 },
  coefRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  hoursRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  hoursCol: { flex: 1, gap: 4 },
  hoursPresets: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  presetChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  presetTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  saveHoursBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  saveHoursTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 14 },
  shortcutCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shortcutIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  shortcutTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 15 },
  shortcutSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
});
