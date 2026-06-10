import { useState } from "react";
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
import { api } from "@/src/api/client";
import { colors, radius, SECTORS, spacing } from "@/src/theme";

type Role = "candidate" | "company" | "admin";

const ROLES: { value: Role; icon: keyof typeof Ionicons.glyphMap; title: string; sub: string }[] = [
  { value: "candidate", icon: "person-outline", title: "Intérimaire / Candidat", sub: "Cherche des missions" },
  { value: "company", icon: "business-outline", title: "Entreprise cliente", sub: "Recrute du personnel" },
  { value: "admin", icon: "shield-checkmark-outline", title: "Administrateur", sub: "Accès complet à l'agence" },
];

export default function AdminCreateUser() {
  const params = useLocalSearchParams<{ role?: string }>();
  const initialRole: Role =
    params.role === "company" || params.role === "admin" || params.role === "candidate"
      ? (params.role as Role)
      : "candidate";

  const [role, setRole] = useState<Role>(initialRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [skillsInput, setSkillsInput] = useState("");
  const [scopeSectors, setScopeSectors] = useState<string[]>([]);
  const [scopeCity, setScopeCity] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    if (!email.trim() || password.length < 6) {
      setError("Email et mot de passe (6+ caractères) requis.");
      return;
    }
    if (role === "company" && !companyName.trim()) {
      setError("Nom de l'entreprise requis.");
      return;
    }
    setSubmitting(true);
    try {
      await api("/admin/users", {
        method: "POST",
        body: {
          email: email.trim(),
          password,
          role,
          full_name: fullName || undefined,
          company_name: role === "company" ? companyName.trim() : undefined,
          phone: phone || undefined,
          city: city || undefined,
          bio: bio || undefined,
          skills:
            role === "candidate"
              ? skillsInput.split(",").map((s) => s.trim()).filter(Boolean)
              : [],
          scope_sectors: role === "admin" ? scopeSectors : [],
          scope_cities:
            role === "admin"
              ? scopeCity.split(",").map((s) => s.trim()).filter(Boolean)
              : [],
        },
      });
      setToast(
        role === "admin"
          ? "Administrateur ajouté"
          : role === "company"
          ? "Entreprise créée"
          : "Intérimaire créé"
      );
      setTimeout(() => router.back(), 900);
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setSubmitting(false);
    }
  };

  const generatePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    let p = "";
    for (let i = 0; i < 10; i++) p += chars[Math.floor(Math.random() * chars.length)];
    setPassword(p);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Nouveau compte</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionLabel}>Type de compte</Text>
          <View style={{ gap: spacing.sm }}>
            {ROLES.map((r) => {
              const sel = r.value === role;
              return (
                <Pressable
                  key={r.value}
                  testID={`cu-role-${r.value}`}
                  onPress={() => setRole(r.value)}
                  style={[styles.roleCard, sel && styles.roleCardSel]}
                >
                  <View
                    style={[
                      styles.roleIcon,
                      sel && { backgroundColor: colors.brandPrimary },
                    ]}
                  >
                    <Ionicons
                      name={r.icon}
                      size={20}
                      color={sel ? colors.onBrandPrimary : colors.brandPrimary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.roleTitle}>{r.title}</Text>
                    <Text style={styles.roleSub}>{r.sub}</Text>
                  </View>
                  {sel && (
                    <Ionicons name="checkmark-circle" size={22} color={colors.brandPrimary} />
                  )}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Email *</Text>
            <TextInput
              testID="cu-email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="prenom.nom@email.fr"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <View style={styles.passLabelRow}>
              <Text style={styles.label}>Mot de passe *</Text>
              <Pressable testID="cu-generate-pwd" onPress={generatePassword}>
                <Text style={styles.generateTxt}>Générer</Text>
              </Pressable>
            </View>
            <TextInput
              testID="cu-password"
              value={password}
              onChangeText={setPassword}
              placeholder="6 caractères minimum"
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoCapitalize="none"
            />
            <Text style={styles.hint}>
              Communiquez ce mot de passe au nouvel utilisateur. Il pourra le changer plus tard.
            </Text>

            <Text style={styles.label}>
              {role === "company" ? "Nom du contact" : "Nom complet"}
            </Text>
            <TextInput
              testID="cu-fullname"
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
                  testID="cu-company"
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
              testID="cu-city"
              value={city}
              onChangeText={setCity}
              placeholder="Paris"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Téléphone</Text>
            <TextInput
              testID="cu-phone"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+33 6 ..."
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {role !== "admin" && (
              <>
                <Text style={styles.label}>
                  {role === "company" ? "Description" : "À propos"}
                </Text>
                <TextInput
                  testID="cu-bio"
                  value={bio}
                  onChangeText={setBio}
                  multiline
                  style={[styles.input, { minHeight: 80 }]}
                  placeholderTextColor={colors.muted}
                />
              </>
            )}

            {role === "candidate" && (
              <>
                <Text style={styles.label}>Compétences (séparées par virgule)</Text>
                <TextInput
                  testID="cu-skills"
                  value={skillsInput}
                  onChangeText={setSkillsInput}
                  placeholder="Service en salle, CACES 3, Caisse..."
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </>
            )}

            {role === "admin" && (
              <>
                <Text style={styles.sectionLabel}>Périmètre du collègue</Text>
                <Text style={styles.hint}>
                  Limite ce qu'il voit dans son interface. Laisser vide pour un accès complet (super admin).
                </Text>

                <Text style={styles.label}>Secteurs autorisés</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: spacing.sm, paddingVertical: 4 }}
                >
                  {SECTORS.filter((s) => s !== "Tous").map((s) => {
                    const sel = scopeSectors.includes(s);
                    return (
                      <Pressable
                        key={s}
                        testID={`cu-scope-sector-${s}`}
                        onPress={() =>
                          setScopeSectors((prev) =>
                            prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
                          )
                        }
                        style={[styles.scopeChip, sel && styles.scopeChipSel]}
                      >
                        <Text
                          style={[styles.scopeChipTxt, sel && styles.scopeChipTxtSel]}
                        >
                          {s}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={styles.label}>Régions / villes autorisées (séparées par virgule)</Text>
                <TextInput
                  testID="cu-scope-cities"
                  value={scopeCity}
                  onChangeText={setScopeCity}
                  placeholder="Paris, Lyon, Marseille"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
                <Text style={styles.hint}>
                  Il ne verra que les candidats, entreprises et réservations qui correspondent.
                </Text>
              </>
            )}

            {error ? (
              <Text style={styles.error} testID="cu-error">
                {error}
              </Text>
            ) : null}

            <Pressable
              testID="cu-submit"
              onPress={handleSubmit}
              disabled={submitting}
              style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.onBrandPrimary} />
              ) : (
                <Text style={styles.submitTxt}>
                  {role === "admin"
                    ? "Ajouter cet administrateur"
                    : role === "company"
                    ? "Créer le compte entreprise"
                    : "Créer le compte intérimaire"}
                </Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {toast && (
        <View style={styles.toast} testID="toast">
          <Ionicons name="checkmark-circle" size={18} color={colors.onBrandPrimary} />
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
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
  sectionLabel: {
    fontSize: 12,
    color: colors.onSurfaceTertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: spacing.xs,
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  roleCardSel: { borderColor: colors.brandPrimary, backgroundColor: colors.brandSecondary },
  roleIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  roleTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  roleSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  form: { gap: 4, marginTop: spacing.md },
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.sm },
  passLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: spacing.sm,
  },
  generateTxt: { color: colors.brandPrimary, fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
    textAlignVertical: "top",
  },
  hint: { fontSize: 11, color: colors.muted, marginTop: 4 },
  error: { color: colors.error, marginTop: spacing.sm, fontSize: 13 },
  submitBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  submitTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 15 },
  toast: {
    position: "absolute",
    bottom: 24,
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    backgroundColor: colors.success,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  toastTxt: { color: colors.onBrandPrimary, fontWeight: "700" },
  scopeChip: {
    flexShrink: 0,
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  scopeChipSel: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  scopeChipTxt: { color: colors.onSurfaceTertiary, fontWeight: "600", fontSize: 12 },
  scopeChipTxtSel: { color: colors.onBrandPrimary },
});
