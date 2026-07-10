import { useEffect, useState } from "react";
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
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

type Role = "candidate" | "company";

export default function Register() {
  const { signUp } = useAuth();
  const params = useLocalSearchParams<{ role?: string; redirect?: string }>();
  const initialRole: Role = params?.role === "company" ? "company" : "candidate";
  const [role, setRole] = useState<Role>(initialRole);

  // Update role if the query param changes (e.g. deep-link navigation).
  useEffect(() => {
    if (params?.role === "company" && role !== "company") setRole("company");
    if (params?.role === "candidate" && role !== "candidate") setRole("candidate");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.role]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setLoading(true);
    try {
      await signUp({
        email: email.trim(),
        password,
        role,
        full_name: fullName || undefined,
        company_name: role === "company" ? companyName || undefined : undefined,
        city: city || undefined,
        phone: phone || undefined,
      });
      const redirect = typeof params?.redirect === "string" ? params.redirect : null;
      if (redirect) {
        router.replace(redirect as any);
      } else {
        router.replace("/(tabs)");
      }
    } catch (e: any) {
      setError(e.message || "Erreur d'inscription");
    } finally {
      setLoading(false);
    }
  };

  const RoleCard = ({
    value,
    icon,
    title,
    sub,
  }: {
    value: Role;
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    sub: string;
  }) => {
    const selected = role === value;
    return (
      <Pressable
        testID={`role-${value}-card`}
        onPress={() => setRole(value)}
        style={[styles.roleCard, selected && styles.roleCardSelected]}
      >
        <View style={[styles.roleIcon, selected && { backgroundColor: colors.brandPrimary }]}>
          <Ionicons
            name={icon}
            size={22}
            color={selected ? colors.onBrandPrimary : colors.brandPrimary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.roleTitle}>{title}</Text>
          <Text style={styles.roleSub}>{sub}</Text>
        </View>
        {selected && <Ionicons name="checkmark-circle" size={22} color={colors.brandPrimary} />}
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <Pressable
              testID="back-button"
              onPress={() => router.back()}
              style={styles.backBtn}
            >
              <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
            </Pressable>
            <Text style={styles.h1}>Créer un compte</Text>
          </View>

          <Text style={styles.sectionLabel}>Je suis</Text>
          <View style={{ gap: spacing.sm }}>
            <RoleCard
              value="candidate"
              icon="person-outline"
              title="Candidat / Intérimaire"
              sub="Trouver des missions près de chez moi"
            />
            <RoleCard
              value="company"
              icon="business-outline"
              title="Entreprise"
              sub="Recruter du personnel en intérim"
            />
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Email *</Text>
            <TextInput
              testID="register-email-input"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="[email protected]"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Mot de passe *</Text>
            <TextInput
              testID="register-password-input"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="6 caractères minimum"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>
              {role === "company" ? "Nom du contact" : "Nom complet"}
            </Text>
            <TextInput
              testID="register-fullname-input"
              value={fullName}
              onChangeText={setFullName}
              placeholder={role === "company" ? "Marie Dubois" : "Lucas Bernard"}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {role === "company" && (
              <>
                <Text style={styles.label}>Nom de l'entreprise *</Text>
                <TextInput
                  testID="register-company-input"
                  value={companyName}
                  onChangeText={setCompanyName}
                  placeholder="Le Bistrot Parisien"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </>
            )}

            <Text style={styles.label}>Ville</Text>
            <TextInput
              testID="register-city-input"
              value={city}
              onChangeText={setCity}
              placeholder="Paris"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Téléphone</Text>
            <TextInput
              testID="register-phone-input"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+33 6 ..."
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {error ? (
              <Text style={styles.errorTxt} testID="register-error">
                {error}
              </Text>
            ) : null}

            <Pressable
              testID="register-submit-button"
              onPress={handleSubmit}
              disabled={
                loading ||
                !email ||
                !password ||
                (role === "company" && !companyName)
              }
              style={({ pressed }) => [
                styles.primaryBtn,
                (loading ||
                  !email ||
                  !password ||
                  (role === "company" && !companyName)) && { opacity: 0.6 },
                pressed && { opacity: 0.85 },
              ]}
            >
              {loading ? (
                <ActivityIndicator color={colors.onBrandPrimary} />
              ) : (
                <Text style={styles.primaryBtnTxt}>Créer mon compte</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backBtn: { padding: spacing.xs },
  h1: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  sectionLabel: {
    fontSize: 13,
    color: colors.onSurfaceTertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: spacing.sm,
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  roleCardSelected: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  roleIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  roleTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  roleSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  form: { gap: spacing.xs, marginTop: spacing.md },
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
  },
  errorTxt: { color: colors.error, marginTop: spacing.sm, fontSize: 13 },
  primaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  primaryBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 16 },
});
