import { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Internal-only escape hatch: set EXPO_PUBLIC_SHOW_DEMO=1 in the env to
  // re-enable the one-tap demo login buttons. Off by default in production.
  const showDemo = process.env.EXPO_PUBLIC_SHOW_DEMO === "1";

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const u = await signIn(email.trim(), password);
      if (u.role === "admin") {
        router.replace("/(admin)");
      } else {
        router.replace("/(tabs)");
      }
    } catch (e: any) {
      setError(e.message || "Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const AT = String.fromCharCode(64);
  const fillDemo = (kind: "candidate" | "company" | "admin") => {
    if (kind === "admin") {
      setEmail(`admin${AT}slash-interim.fr`);
      setPassword("admin1234");
    } else {
      setEmail(kind === "candidate" ? `lucas${AT}example.fr` : `contact1${AT}bistrot.fr`);
      setPassword("demo1234");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandBlock}>
            <Image
              testID="brand-logo"
              source={require("../../assets/slash-logo.jpeg")}
              style={styles.logoImg}
              resizeMode="contain"
            />
            <Text style={styles.brandName}>Slash Intérim</Text>
            <Text style={styles.tagline}>Votre agence d'intérim, dans la poche.</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.h1}>Connexion</Text>

            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="login-email-input"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="[email protected]"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Mot de passe</Text>
            <TextInput
              testID="login-password-input"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {error ? (
              <Text style={styles.errorTxt} testID="login-error">
                {error}
              </Text>
            ) : null}

            <Pressable
              testID="login-submit-button"
              onPress={handleLogin}
              disabled={loading || !email || !password}
              style={({ pressed }) => [
                styles.primaryBtn,
                (loading || !email || !password) && { opacity: 0.6 },
                pressed && { opacity: 0.85 },
              ]}
            >
              {loading ? (
                <ActivityIndicator color={colors.onBrandPrimary} />
              ) : (
                <Text style={styles.primaryBtnTxt}>Se connecter</Text>
              )}
            </Pressable>

            {showDemo && (
              <View style={styles.demoRow}>
                <Pressable
                  testID="demo-candidate-btn"
                  style={styles.demoBtn}
                  onPress={() => fillDemo("candidate")}
                >
                  <Text style={styles.demoTxt}>Candidat</Text>
                </Pressable>
                <Pressable
                  testID="demo-company-btn"
                  style={styles.demoBtn}
                  onPress={() => fillDemo("company")}
                >
                  <Text style={styles.demoTxt}>Entreprise</Text>
                </Pressable>
                <Pressable
                  testID="demo-admin-btn"
                  style={[styles.demoBtn, { backgroundColor: colors.brandPrimary }]}
                  onPress={() => fillDemo("admin")}
                >
                  <Text style={[styles.demoTxt, { color: colors.onBrandPrimary }]}>Admin</Text>
                </Pressable>
              </View>
            )}
          </View>

          <View style={styles.signupRow}>
            <Text style={styles.signupTxt}>Pas encore de compte ?</Text>
            <Link href="/(auth)/register" asChild>
              <Pressable testID="goto-register-link">
                <Text style={styles.signupLink}> S&apos;inscrire</Text>
              </Pressable>
            </Link>
          </View>

          {/* Public presentation page for prospective client companies */}
          <Link href="/entreprises" asChild>
            <Pressable testID="goto-presentation-link" style={styles.presentationBtn}>
              <Ionicons name="business-outline" size={18} color={colors.brandPrimary} />
              <Text style={styles.presentationBtnTxt}>
                Vous êtes une entreprise ? Voir la présentation & simulateur
              </Text>
              <Ionicons name="arrow-forward" size={16} color={colors.brandPrimary} />
            </Pressable>
          </Link>

          {/* Public presentation page for prospective candidates */}
          <Link href="/interimaires" asChild>
            <Pressable testID="goto-candidate-presentation-link" style={styles.presentationBtn}>
              <Ionicons name="person-outline" size={18} color={colors.brandPrimary} />
              <Text style={styles.presentationBtnTxt}>
                Vous êtes intérimaire ? Découvrir Slash Intérim
              </Text>
              <Ionicons name="arrow-forward" size={16} color={colors.brandPrimary} />
            </Pressable>
          </Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.xl },
  brandBlock: { alignItems: "center", marginTop: spacing.xl, gap: spacing.xs },
  logoImg: { width: 140, height: 140 },
  brandName: { fontSize: 28, fontWeight: "800", color: colors.onSurface, letterSpacing: 0.3 },
  tagline: { fontSize: 14, color: colors.muted },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  h1: { fontSize: 22, fontWeight: "700", color: colors.onSurface, marginBottom: spacing.sm },
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  primaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  primaryBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 16 },
  errorTxt: { color: colors.error, marginTop: spacing.sm, fontSize: 13 },
  demoRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  demoBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
  },
  demoTxt: { color: colors.onBrandSecondary, fontWeight: "600", fontSize: 13 },
  signupRow: { flexDirection: "row", justifyContent: "center", alignItems: "center" },
  signupTxt: { color: colors.muted, fontSize: 14 },
  signupLink: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
  presentationBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  presentationBtnTxt: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
    flexShrink: 1,
    textAlign: "center",
  },
});
