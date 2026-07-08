import { useState, useEffect } from "react";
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
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

export default function ProfileTab() {
  const { user, signOut, refresh } = useAuth();
  const isCompany = user?.role === "company";
  const params = useLocalSearchParams<{ edit?: string }>();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [companyName, setCompanyName] = useState(user?.company_name || "");
  const [city, setCity] = useState(user?.city || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [skillsInput, setSkillsInput] = useState((user?.skills || []).join(", "));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (params?.edit === "1") setEditing(true);
  }, [params?.edit]);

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

          {!isCompany && !editing && <ChecklistBanner user={user} />}

          {editing ? (
            <View style={styles.form}>
              {isCompany && (
                <>
                  <Text style={styles.label}>Nom de l&apos;entreprise</Text>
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

          {!isCompany && !editing && (
            <Pressable
              testID="open-documents-btn"
              onPress={() => router.push("/documents")}
              style={styles.docsShortcut}
            >
              <View style={styles.docsIcon}>
                <Ionicons name="shield-checkmark" size={20} color={colors.onBrandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Mes documents</Text>
                <Text style={styles.docsSub}>
                  CNI, carte vitale, justificatif, RIB
                </Text>
              </View>
              {(() => {
                const ds = user?.documents_summary || {};
                const verified = ["id_card", "vital_card", "address_proof", "rib", "cv"].filter(
                  (k) => (ds as any)[k]?.status === "verified",
                ).length;
                return (
                  <View style={styles.docsBadge}>
                    <Text style={styles.docsBadgeTxt}>{verified}/4</Text>
                  </View>
                );
              })()}
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}

          {!editing && (
            <Pressable
              testID="open-contracts-btn"
              onPress={() => router.push("/contracts")}
              style={styles.docsShortcut}
            >
              <View style={[styles.docsIcon, { backgroundColor: "#111" }]}>
                <Ionicons name="document-text" size={20} color={colors.brandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Mes contrats</Text>
                <Text style={styles.docsSub}>
                  Contrats à signer, historique signés
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}

          {!editing && (
            <Pressable
              testID="open-timesheets-btn"
              onPress={() => router.push("/timesheets")}
              style={styles.docsShortcut}
            >
              <View style={[styles.docsIcon, { backgroundColor: colors.brandSecondary }]}>
                <Ionicons name="time" size={20} color={colors.onBrandSecondary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Relevés d&apos;heures</Text>
                <Text style={styles.docsSub}>
                  {isCompany ? "Valider les heures de vos candidats" : "Saisir mes heures hebdo"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}

          {!isCompany && !editing && (
            <Pressable
              testID="open-advances-btn"
              onPress={() => router.push("/advances")}
              style={styles.docsShortcut}
            >
              <View style={[styles.docsIcon, { backgroundColor: "#16A34A" }]}>
                <Ionicons name="wallet" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Demandes d&apos;acompte</Text>
                <Text style={styles.docsSub}>Avance sur salaire · payé par l&apos;agence</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}

          {!isCompany && !editing && (
            <Pressable
              testID="open-availabilities-btn"
              onPress={() => router.push("/availabilities")}
              style={styles.docsShortcut}
            >
              <View style={[styles.docsIcon, { backgroundColor: "#F97316" }]}>
                <Ionicons name="calendar" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Mes disponibilités</Text>
                <Text style={styles.docsSub}>Indiquer vos périodes libres ou occupées</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}

          {isCompany && !editing && (
            <Pressable
              testID="open-invoices-btn"
              onPress={() => router.push("/invoices")}
              style={styles.docsShortcut}
            >
              <View style={[styles.docsIcon, { backgroundColor: "#16A34A" }]}>
                <Ionicons name="receipt" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.docsTitle}>Mes factures</Text>
                <Text style={styles.docsSub}>
                  Voir, télécharger et payer (SEPA)
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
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

function ChecklistBanner({ user }: { user: any }) {
  const items = [
    !!user?.full_name,
    !!user?.phone,
    !!user?.city,
    !!user?.bio,
    (user?.skills?.length || 0) > 0,
  ];
  const done = items.filter(Boolean).length;
  const total = items.length;
  const pct = Math.round((done / total) * 100);
  const complete = done === total;

  return (
    <Pressable
      testID="checklist-banner"
      onPress={() => router.push("/profile-checklist")}
      style={styles.checklistBanner}
    >
      <View style={styles.checklistHeader}>
        <View style={styles.checklistIconCircle}>
          <Ionicons
            name={complete ? "checkmark-circle" : "rocket-outline"}
            size={22}
            color={colors.onBrandPrimary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.checklistTitle}>
            {complete ? "Profil complet" : "Complète ton profil"}
          </Text>
          <Text style={styles.checklistMeta}>
            {complete
              ? "Tu maximises tes chances d'être recruté"
              : `${done} / ${total} étapes — booste ta visibilité`}
          </Text>
        </View>
        <Text style={styles.checklistPct}>{pct}%</Text>
      </View>
      <View style={styles.checklistBar}>
        <View style={[styles.checklistBarFill, { width: `${pct}%` }]} />
      </View>
      <View style={styles.checklistCta}>
        <Text style={styles.checklistCtaTxt}>
          {complete ? "Voir le détail" : "Continuer"}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={colors.onBrandPrimary} />
      </View>
    </Pressable>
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
  checklistBanner: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  checklistHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  checklistIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  checklistTitle: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 16 },
  checklistMeta: { color: colors.onBrandPrimary, opacity: 0.85, fontSize: 12, marginTop: 2 },
  checklistPct: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 20 },
  checklistBar: {
    height: 6,
    backgroundColor: "rgba(0,0,0,0.15)",
    borderRadius: 3,
    overflow: "hidden",
  },
  checklistBarFill: { height: "100%", backgroundColor: colors.onBrandPrimary, borderRadius: 3 },
  checklistCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
  },
  checklistCtaTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  docsShortcut: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  docsIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  docsTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 15 },
  docsSub: { color: colors.muted, fontSize: 12, marginTop: 1 },
  docsBadge: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  docsBadgeTxt: { color: colors.onBrandSecondary, fontWeight: "800", fontSize: 12 },
});
