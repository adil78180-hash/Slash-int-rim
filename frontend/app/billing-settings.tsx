import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { Stack, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";

type BillingSettings = {
  company_legal_name?: string;
  siret?: string;
  vat_number?: string;
  address?: string;
  iban?: string;
  bic?: string;
  vat_rate?: number;
  payment_terms_days?: number;
  late_fee_clause?: string;
  gocardless_share_link?: string;
};

export default function BillingSettingsScreen() {
  const [data, setData] = useState<BillingSettings>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api<BillingSettings>("/admin/billing-settings");
      setData(s);
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async () => {
    setSaving(true);
    try {
      // Convert numerics
      const payload: any = { ...data };
      if (typeof payload.vat_rate === "string") {
        payload.vat_rate = parseFloat(String(payload.vat_rate).replace(",", ".")) || 0.20;
      }
      if (typeof payload.payment_terms_days === "string") {
        payload.payment_terms_days = parseInt(String(payload.payment_terms_days), 10) || 30;
      }
      const fresh = await api<BillingSettings>("/admin/billing-settings", {
        method: "PATCH",
        body: payload,
      });
      setData(fresh);
      Alert.alert("Enregistré", "Mentions légales mises à jour. Les futures factures les utiliseront.");
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "");
    } finally {
      setSaving(false);
    }
  };

  const setField = (k: keyof BillingSettings, v: any) =>
    setData((d) => ({ ...d, [k]: v }));

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: true, title: "Mentions légales facture" }} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll}>

          <View style={styles.infoBox}>
            <Ionicons name="information-circle" size={18} color={colors.brandPrimary} />
            <Text style={styles.infoTxt}>
              Ces informations apparaissent en haut et en bas de toutes les factures PDF émises.
              Elles n'affectent pas les factures déjà créées.
            </Text>
          </View>

          <Section title="Identité légale">
            <Field label="Raison sociale" value={data.company_legal_name}
              onChange={(v) => setField("company_legal_name", v)}
              placeholder="Ex : Slash Intérim SARL" />
            <Field label="SIRET (14 chiffres)" value={data.siret}
              onChange={(v) => setField("siret", v)}
              placeholder="12345678900012"
              keyboardType="numeric" />
            <Field label="N° TVA intracommunautaire" value={data.vat_number}
              onChange={(v) => setField("vat_number", v)}
              placeholder="FR12345678901" />
            <Field label="Adresse complète" value={data.address}
              onChange={(v) => setField("address", v)}
              placeholder="12 rue de la Paix, 75002 Paris"
              multiline />
          </Section>

          <Section title="Coordonnées bancaires (RIB)">
            <Field label="IBAN" value={data.iban}
              onChange={(v) => setField("iban", v)}
              placeholder="FR76 1234 5678 9012 3456 7890 123" />
            <Field label="BIC / SWIFT" value={data.bic}
              onChange={(v) => setField("bic", v)}
              placeholder="BNPAFRPP" />
          </Section>

          <Section title="Conditions commerciales">
            <Field label="Taux de TVA (ex: 0.20 pour 20%)" value={String(data.vat_rate ?? "")}
              onChange={(v) => setField("vat_rate", v)}
              placeholder="0.20"
              keyboardType="decimal-pad" />
            <Field label="Délai de paiement (jours)" value={String(data.payment_terms_days ?? "")}
              onChange={(v) => setField("payment_terms_days", v)}
              placeholder="30"
              keyboardType="numeric" />
            <Field label="Clause de pénalités de retard" value={data.late_fee_clause}
              onChange={(v) => setField("late_fee_clause", v)}
              multiline
              placeholder="En cas de retard..." />
          </Section>

          <Section title="GoCardless (prélèvement SEPA)">
            <Field label="Lien de configuration mandat SEPA" value={data.gocardless_share_link}
              onChange={(v) => setField("gocardless_share_link", v)}
              placeholder="https://manage.gocardless.com/setup-payments/share?..." />
            <Text style={styles.hint}>
              Ce lien apparaît sur chaque facture pour permettre aux entreprises de
              configurer leur mandat SEPA en autonomie.
            </Text>
          </Section>

          <Pressable
            testID="save-billing-settings"
            onPress={save}
            disabled={saving}
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          >
            {saving ? <ActivityIndicator color={colors.onBrandPrimary} /> : (
              <>
                <Ionicons name="save" size={18} color={colors.onBrandPrimary} />
                <Text style={styles.saveTxt}>Enregistrer</Text>
              </>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: any }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field({
  label, value, onChange, placeholder, multiline, keyboardType,
}: {
  label: string;
  value: any;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: any;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value ?? ""}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        keyboardType={keyboardType}
        style={[styles.input, multiline && { minHeight: 70, textAlignVertical: "top" }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.md, gap: spacing.md, paddingBottom: 60 },
  infoBox: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    backgroundColor: "#FEF3C7",
    padding: spacing.sm,
    borderRadius: radius.md,
    borderLeftWidth: 4,
    borderLeftColor: colors.brandPrimary,
  },
  infoTxt: { color: "#92400E", fontSize: 12, flex: 1, lineHeight: 17 },
  section: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  sectionTitle: { fontWeight: "800", fontSize: 14, color: colors.onSurface, marginBottom: 4 },
  field: { gap: 4 },
  label: { color: colors.onSurfaceTertiary, fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 9,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  hint: { color: colors.muted, fontSize: 11, marginTop: 2 },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  saveTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 15 },
});
