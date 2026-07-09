import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";

type SyncSummary = {
  fetched: number;
  upserted: number;
  skipped: number;
  error?: string;
};

type SyncResult = {
  dry_run: boolean;
  source_url: string;
  source_counts: Record<string, number>;
  summary: Record<string, SyncSummary>;
};

const DEFAULT_SOURCE_URL = "https://booking-interim.preview.emergentagent.com";

export default function AdminSyncPage() {
  const [sourceUrl, setSourceUrl] = useState(DEFAULT_SOURCE_URL);
  const [email, setEmail] = useState("admin@slash-interim.fr");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [dryRun, setDryRun] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);

  const runSync = async () => {
    setError(null);
    setResult(null);
    if (!sourceUrl.trim().startsWith("http")) {
      return setError("URL source invalide");
    }
    if (!email.trim() || !password) {
      return setError("Email et mot de passe requis");
    }

    const confirmMsg = dryRun
      ? "Lancer un test à blanc (aucune donnée ne sera écrite) ?"
      : `Migrer TOUTES les données depuis ${sourceUrl.trim()} vers cet environnement ?`;

    const doIt = async () => {
      setBusy(true);
      try {
        const res = await api<SyncResult>("/admin/data/sync-from", {
          method: "POST",
          body: {
            source_url: sourceUrl.trim(),
            source_email: email.trim(),
            source_password: password,
            dry_run: dryRun,
          },
        });
        setResult(res);
      } catch (e: any) {
        setError(e.message || "Erreur");
      } finally {
        setBusy(false);
      }
    };

    if (Platform.OS === "web") {
      if (confirm(confirmMsg)) doIt();
      return;
    }
    Alert.alert("Confirmation", confirmMsg, [
      { text: "Annuler", style: "cancel" },
      { text: "Confirmer", style: "destructive", onPress: doIt },
    ]);
  };

  const totalUpserted = result
    ? Object.values(result.summary).reduce((s, v) => s + (v.upserted || 0), 0)
    : 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Synchroniser les données</Text>
          <Text style={styles.subtitle}>Migrer preview → production</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.warningCard}>
          <Ionicons name="warning" size={18} color={colors.warning} />
          <Text style={styles.warningTxt}>
            Cette opération importe TOUTES les données de l&apos;environnement source (utilisateurs,
            missions, contrats, etc.) dans l&apos;environnement actuel. Les documents existants
            avec le même id sont écrasés. Recommandé : tester d&apos;abord en mode &laquo; Test à blanc &raquo;.
          </Text>
        </View>

        <Text style={styles.label}>URL source</Text>
        <TextInput
          value={sourceUrl}
          onChangeText={setSourceUrl}
          placeholder="https://…preview.emergentagent.com"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          testID="source-url-input"
        />

        <Text style={styles.label}>Email admin (source)</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="admin@slash-interim.fr"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          keyboardType="email-address"
          style={styles.input}
          testID="source-email-input"
        />

        <Text style={styles.label}>Mot de passe admin (source)</Text>
        <View style={styles.passwordRow}>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Mot de passe"
            placeholderTextColor={colors.muted}
            secureTextEntry={!showPassword}
            style={[styles.input, { flex: 1 }]}
            testID="source-password-input"
          />
          <Pressable
            onPress={() => setShowPassword((v) => !v)}
            style={styles.eyeBtn}
            hitSlop={8}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={18}
              color={colors.muted}
            />
          </Pressable>
        </View>

        <Pressable
          onPress={() => setDryRun((v) => !v)}
          style={styles.toggleRow}
          testID="toggle-dryrun"
        >
          <Ionicons
            name={dryRun ? "checkmark-circle" : "ellipse-outline"}
            size={22}
            color={dryRun ? colors.success : colors.muted}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.toggleTitle}>Test à blanc (dry run)</Text>
            <Text style={styles.toggleSub}>
              Compter les documents sans les importer. Idéal pour valider avant.
            </Text>
          </View>
        </Pressable>

        {error && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={16} color={colors.error} />
            <Text style={styles.errorTxt}>{error}</Text>
          </View>
        )}

        <Pressable
          onPress={runSync}
          style={[
            styles.runBtn,
            !dryRun && styles.runBtnDanger,
            busy && { opacity: 0.6 },
          ]}
          disabled={busy}
          testID="run-sync-btn"
        >
          {busy ? (
            <ActivityIndicator color={colors.onBrandPrimary} />
          ) : (
            <>
              <Ionicons
                name={dryRun ? "beaker-outline" : "cloud-download"}
                size={18}
                color={colors.onBrandPrimary}
              />
              <Text style={styles.runBtnTxt}>
                {dryRun ? "Tester la migration" : "LANCER la migration"}
              </Text>
            </>
          )}
        </Pressable>

        {result && (
          <View style={styles.resultCard}>
            <View style={styles.resultHeader}>
              <Ionicons
                name="checkmark-circle"
                size={18}
                color={colors.success}
              />
              <Text style={styles.resultTitle}>
                {result.dry_run ? "Simulation" : "Migration"} — {totalUpserted}{" "}
                document(s) {result.dry_run ? "seraient importé(s)" : "importé(s)"}
              </Text>
            </View>
            <Text style={styles.resultSub}>Depuis {result.source_url}</Text>

            <View style={styles.tableHeader}>
              <Text style={[styles.tableCol, { flex: 2, color: colors.muted }]}>
                Collection
              </Text>
              <Text style={[styles.tableCol, { color: colors.muted }]}>Source</Text>
              <Text style={[styles.tableCol, { color: colors.muted }]}>Locale</Text>
              <Text style={[styles.tableCol, { color: colors.muted }]}>Import</Text>
            </View>
            {Object.entries(result.summary)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([coll, s]) => (
                <View style={styles.tableRow} key={coll}>
                  <Text style={[styles.tableCol, { flex: 2, fontWeight: "700" }]}>
                    {coll}
                  </Text>
                  <Text style={styles.tableCol}>{result.source_counts?.[coll] ?? "—"}</Text>
                  <Text style={styles.tableCol}>{s.fetched}</Text>
                  <Text
                    style={[
                      styles.tableCol,
                      { color: s.upserted > 0 ? colors.success : colors.muted },
                    ]}
                  >
                    {s.upserted > 0 ? `+${s.upserted}` : s.error ? "❌" : "0"}
                  </Text>
                </View>
              ))}
          </View>
        )}
      </ScrollView>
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
  content: { padding: spacing.lg, paddingBottom: 120 },
  warningCard: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warning + "15",
    borderWidth: 1,
    borderColor: colors.warning + "40",
    marginBottom: spacing.md,
  },
  warningTxt: { color: colors.onSurface, fontSize: 12, flex: 1, lineHeight: 18 },
  label: {
    color: colors.onSurfaceTertiary,
    fontSize: 12,
    marginTop: spacing.sm,
    marginBottom: 6,
    fontWeight: "700",
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
  },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  eyeBtn: { padding: 10 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  toggleSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  errorBox: {
    flexDirection: "row",
    gap: 6,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.error + "10",
    borderWidth: 1,
    borderColor: colors.error + "40",
    alignItems: "center",
  },
  errorTxt: { color: colors.error, fontSize: 12, fontWeight: "700", flex: 1 },
  runBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.lg,
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
  },
  runBtnDanger: { backgroundColor: colors.error },
  runBtnTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  resultCard: {
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resultHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  resultTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 14 },
  resultSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  tableHeader: {
    flexDirection: "row",
    marginTop: spacing.md,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border + "40",
  },
  tableCol: { flex: 1, color: colors.onSurface, fontSize: 12 },
});
