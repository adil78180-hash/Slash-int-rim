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
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

export default function ProfileTab() {
  const { user, signOut, refresh } = useAuth();
  const isCompany = user?.role === "company";

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [companyName, setCompanyName] = useState(user?.company_name || "");
  const [city, setCity] = useState(user?.city || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [skillsInput, setSkillsInput] = useState((user?.skills || []).join(", "));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api("/profile", {
        method: "PATCH",
        body: {
          full_name: fullName,
          company_name: isCompany ? companyName : undefined,
          city,
          phone,
          bio,
          skills: skillsInput
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      await refresh();
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/login");
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Text style={styles.title}>Profil</Text>
            {!editing ? (
              <Pressable
                testID="edit-profile-btn"
                style={styles.editBtn}
                onPress={() => setEditing(true)}
              >
                <Ionicons name="create-outline" size={18} color={colors.brandPrimary} />
                <Text style={styles.editBtnTxt}>Modifier</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.avatarBlock}>
            <View style={styles.avatar}>
              <Ionicons
                name={isCompany ? "business" : "person"}
                size={36}
                color={colors.onBrandPrimary}
              />
            </View>
            <Text style={styles.userName} testID="profile-name">
              {isCompany ? user?.company_name : user?.full_name || user?.email}
            </Text>
            <Text style={styles.userMeta}>{user?.email}</Text>
            <View style={styles.roleBadge}>
              <Text style={styles.roleBadgeTxt}>
                {isCompany ? "Compte entreprise" : "Compte candidat"}
              </Text>
            </View>
          </View>

          {editing ? (
            <View style={styles.form}>
              {isCompany && (
                <>
                  <Text style={styles.label}>Nom de l'entreprise</Text>
                  <TextInput
                    testID="profile-company-input"
                    value={companyName}
                    onChangeText={setCompanyName}
                    style={styles.input}
                  />
                </>
              )}
              <Text style={styles.label}>{isCompany ? "Contact" : "Nom complet"}</Text>
              <TextInput
                testID="profile-fullname-input"
                value={fullName}
                onChangeText={setFullName}
                style={styles.input}
              />

              <Text style={styles.label}>Ville</Text>
              <TextInput
                testID="profile-city-input"
                value={city}
                onChangeText={setCity}
                style={styles.input}
              />

              <Text style={styles.label}>Téléphone</Text>
              <TextInput
                testID="profile-phone-input"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                style={styles.input}
              />

              <Text style={styles.label}>{isCompany ? "Description" : "À propos"}</Text>
              <TextInput
                testID="profile-bio-input"
                value={bio}
                onChangeText={setBio}
                multiline
                style={[styles.input, { minHeight: 80 }]}
              />

              {!isCompany && (
                <>
                  <Text style={styles.label}>Compétences (séparées par virgule)</Text>
                  <TextInput
                    testID="profile-skills-input"
                    value={skillsInput}
                    onChangeText={setSkillsInput}
                    placeholder="Service en salle, CACES 3, Caisse..."
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </>
              )}

              <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.md }}>
                <Pressable
                  testID="profile-cancel-btn"
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={() => setEditing(false)}
                >
                  <Text style={styles.secondaryBtnTxt}>Annuler</Text>
                </Pressable>
                <Pressable
                  testID="profile-save-btn"
                  style={[styles.primaryBtn, { flex: 1 }]}
                  onPress={handleSave}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={colors.onBrandPrimary} />
                  ) : (
                    <Text style={styles.primaryBtnTxt}>Enregistrer</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.infoSection}>
              {user?.city ? (
                <InfoRow icon="location-outline" label="Ville" value={user.city} />
              ) : null}
              {user?.phone ? (
                <InfoRow icon="call-outline" label="Téléphone" value={user.phone} />
              ) : null}
              {user?.bio ? (
                <InfoRow icon="document-text-outline" label="À propos" value={user.bio} />
              ) : null}
              {!isCompany && user?.skills && user.skills.length > 0 && (
                <View style={styles.row}>
                  <Ionicons name="star-outline" size={18} color={colors.brandPrimary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowLabel}>Compétences</Text>
                    <View style={styles.skillsWrap}>
                      {user.skills.map((s, i) => (
                        <View key={i} style={styles.skillChip}>
                          <Text style={styles.skillTxt}>{s}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                </View>
              )}
            </View>
          )}

          <Pressable
            testID="signout-btn"
            style={styles.logoutBtn}
            onPress={handleSignOut}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.error} />
            <Text style={styles.logoutTxt}>Se déconnecter</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  editBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  editBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
  avatarBlock: { alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  userName: { fontSize: 20, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  userMeta: { fontSize: 13, color: colors.muted },
  roleBadge: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    marginTop: spacing.xs,
  },
  roleBadgeTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12 },
  infoSection: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  row: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  rowLabel: { color: colors.muted, fontSize: 12, marginBottom: 2 },
  rowValue: { color: colors.onSurface, fontSize: 15 },
  skillsWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: 2 },
  skillChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  skillTxt: { color: colors.onBrandSecondary, fontWeight: "600", fontSize: 12 },
  form: { gap: spacing.xs },
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
  },
  primaryBtn: {
    backgroundColor: colors.brandPrimary,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: "center",
  },
  primaryBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 15 },
  secondaryBtn: {
    backgroundColor: colors.surfaceTertiary,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: "center",
  },
  secondaryBtnTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 15 },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.error,
    marginTop: spacing.sm,
  },
  logoutTxt: { color: colors.error, fontWeight: "700", fontSize: 14 },
});
