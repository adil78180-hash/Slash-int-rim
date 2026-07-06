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
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, LEGAL_MOTIFS, User } from "@/src/api/client";
import { colors, radius, SECTORS, spacing } from "@/src/theme";
import { DateTimeField } from "@/src/components/DateTimeField";

export default function AdminCreateMission() {
  const [companies, setCompanies] = useState<User[]>([]);
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [companyId, setCompanyId] = useState<string>("");
  const [search, setSearch] = useState("");

  const [title, setTitle] = useState("");
  const [sector, setSector] = useState("Restauration");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [hourlyRate, setHourlyRate] = useState("");
  const [requiredCount, setRequiredCount] = useState("1");
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [requirements, setRequirements] = useState("");
  const [referenceContact, setReferenceContact] = useState("");
  const [motif, setMotif] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const minStart = new Date(now.getTime() + 60 * 60 * 1000);
  const minEnd = startDate ? new Date(startDate.getTime() + 60 * 60 * 1000) : minStart;

  useEffect(() => {
    (async () => {
      try {
        const data = await api<{ items: User[] }>("/admin/users?role=company");
        setCompanies(data.items);
      } catch {
        // ignore
      } finally {
        setLoadingCompanies(false);
      }
    })();
  }, []);

  const filteredCompanies = search.trim()
    ? companies.filter((c) => {
        const s = search.toLowerCase();
        return (
          (c.company_name || "").toLowerCase().includes(s) ||
          (c.city || "").toLowerCase().includes(s) ||
          (c.email || "").toLowerCase().includes(s)
        );
      })
    : companies;

  const submit = async () => {
    setError(null);
    const rate = parseFloat(hourlyRate.replace(",", "."));
    const count = parseInt(requiredCount || "1", 10);
    if (!companyId) {
      setError("Sélectionnez une entreprise cliente.");
      return;
    }
    if (!title || !description || !location || !startDate || !endDate || isNaN(rate)) {
      setError("Veuillez remplir tous les champs requis.");
      return;
    }
    if (rate < 20) {
      setError("Le taux horaire brut doit être d'au moins 20 €/h.");
      return;
    }
    if (endDate <= startDate) {
      setError("La date de fin doit être après le début.");
      return;
    }
    setSubmitting(true);
    try {
      await api("/admin/missions", {
        method: "POST",
        body: {
          company_id: companyId,
          title,
          sector,
          description,
          location,
          hourly_rate: rate,
          required_count: count,
          start_date: startDate.toISOString(),
          end_date: endDate.toISOString(),
          requirements: requirements
            .split("\n")
            .map((r) => r.trim())
            .filter(Boolean),
          reference_contact: referenceContact.trim() || undefined,
          motif: motif || undefined,
        },
      });
      router.back();
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCompany = companies.find((c) => c.id === companyId);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Nouvelle mission</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionLabel}>Entreprise cliente *</Text>

          {selectedCompany ? (
            <View style={styles.selectedCard}>
              <View style={styles.companyAvatar}>
                <Ionicons name="business" size={18} color={colors.onBrandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.selectedName}>{selectedCompany.company_name}</Text>
                <Text style={styles.selectedMeta}>
                  {selectedCompany.city || "—"} · {selectedCompany.email}
                </Text>
              </View>
              <Pressable
                testID="change-company"
                onPress={() => setCompanyId("")}
                style={styles.changeBtn}
              >
                <Text style={styles.changeBtnTxt}>Changer</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={18} color={colors.muted} />
                <TextInput
                  testID="company-search"
                  placeholder="Rechercher une entreprise..."
                  placeholderTextColor={colors.muted}
                  value={search}
                  onChangeText={setSearch}
                  style={styles.searchInput}
                />
              </View>

              {loadingCompanies ? (
                <ActivityIndicator color={colors.brandPrimary} />
              ) : filteredCompanies.length === 0 ? (
                <View style={styles.emptyBlock}>
                  <Text style={styles.muted}>
                    Aucune entreprise. Créez-en une via Utilisateurs → + Nouveau.
                  </Text>
                  <Pressable
                    testID="create-company-shortcut"
                    style={styles.linkBtn}
                    onPress={() => router.replace("/admin-create-user?role=company")}
                  >
                    <Ionicons name="add-circle-outline" size={16} color={colors.brandPrimary} />
                    <Text style={styles.linkBtnTxt}>Créer une entreprise</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.companyList}>
                  {filteredCompanies.slice(0, 20).map((c) => (
                    <Pressable
                      key={c.id}
                      testID={`pick-company-${c.id}`}
                      onPress={() => setCompanyId(c.id)}
                      style={styles.companyRow}
                    >
                      <View style={styles.companyAvatarSm}>
                        <Ionicons name="business" size={14} color={colors.onBrandPrimary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.companyName} numberOfLines={1}>
                          {c.company_name || c.full_name || c.email}
                        </Text>
                        <Text style={styles.companyMeta} numberOfLines={1}>
                          {c.city || "—"} · {c.email}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          )}

          <View style={{ height: spacing.md }} />

          <Text style={styles.label}>Titre *</Text>
          <TextInput
            testID="amc-title"
            value={title}
            onChangeText={setTitle}
            placeholder="Ex: Serveur en salle"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />

          <Text style={styles.label}>Secteur</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipContent}
          >
            {SECTORS.filter((s) => s !== "Tous").map((s) => {
              const selected = s === sector;
              return (
                <Pressable
                  key={s}
                  testID={`amc-sector-${s}`}
                  onPress={() => setSector(s)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipTxt, selected && styles.chipTxtSelected]}>{s}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={styles.label}>Description *</Text>
          <TextInput
            testID="amc-description"
            value={description}
            onChangeText={setDescription}
            placeholder="Décrivez la mission..."
            placeholderTextColor={colors.muted}
            multiline
            style={[styles.input, { minHeight: 100 }]}
          />

          <Text style={styles.label}>Lieu *</Text>
          <TextInput
            testID="amc-location"
            value={location}
            onChangeText={setLocation}
            placeholder="Ex: Paris 11ème"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />

          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Taux horaire brut (€) *</Text>
              <TextInput
                testID="amc-rate"
                value={hourlyRate}
                onChangeText={setHourlyRate}
                keyboardType="decimal-pad"
                placeholder="20.0"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
              <Text style={styles.hint}>Minimum 20 €/h brut</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Nb postes</Text>
              <TextInput
                testID="amc-count"
                value={requiredCount}
                onChangeText={setRequiredCount}
                keyboardType="number-pad"
                placeholder="1"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </View>
          </View>

          <DateTimeField
            testID="amc-start"
            label="Début de la mission *"
            value={startDate}
            onChange={(d) => {
              setStartDate(d);
              if (endDate && endDate <= d) {
                setEndDate(new Date(d.getTime() + 4 * 60 * 60 * 1000));
              }
            }}
            minDate={minStart}
            placeholder="Choisir la date et l'heure de début"
          />

          <DateTimeField
            testID="amc-end"
            label="Fin de la mission *"
            value={endDate}
            onChange={setEndDate}
            minDate={minEnd}
            placeholder="Choisir la date et l'heure de fin"
          />

          <Text style={styles.label}>Prérequis (un par ligne)</Text>
          <TextInput
            testID="amc-requirements"
            value={requirements}
            onChangeText={setRequirements}
            multiline
            placeholder="Expérience 6 mois&#10;Tenue de ville"
            placeholderTextColor={colors.muted}
            style={[styles.input, { minHeight: 80 }]}
          />

          <Text style={styles.label}>Motif légal de recours</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipContent}
          >
            {LEGAL_MOTIFS.map((m) => {
              const selected = m.key === motif;
              return (
                <Pressable
                  key={m.key}
                  testID={`amc-motif-${m.key}`}
                  onPress={() => setMotif(selected ? "" : m.key)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text
                    style={[styles.chipTxt, selected && styles.chipTxtSelected]}
                    numberOfLines={1}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={styles.hint}>
            Obligatoire pour la conformité L1251-6. Repris automatiquement sur les
            contrats générés.
          </Text>

          <Text style={styles.label}>Contact référent à l&apos;arrivée</Text>
          <TextInput
            testID="amc-reference"
            value={referenceContact}
            onChangeText={setReferenceContact}
            placeholder="Ex : Demander Sylvie à l'accueil"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <Text style={styles.hint}>Affiché à l&apos;intérimaire dans le détail de la mission.</Text>

          {error ? (
            <Text style={styles.errorTxt} testID="amc-error">
              {error}
            </Text>
          ) : null}

          <Pressable
            testID="amc-submit"
            style={[styles.submit, submitting && { opacity: 0.6 }]}
            onPress={submit}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={colors.onBrandPrimary} />
            ) : (
              <Text style={styles.submitTxt}>Publier la mission</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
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
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: 4 },
  sectionLabel: {
    fontSize: 12,
    color: colors.onSurfaceTertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  selectedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  companyAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  companyAvatarSm: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedName: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  selectedMeta: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  changeBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  changeBtnTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 11 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, paddingVertical: 10, color: colors.onSurface, fontSize: 14 },
  companyList: { gap: spacing.xs, marginTop: spacing.sm },
  companyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  companyName: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  companyMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  emptyBlock: {
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
    alignItems: "center",
  },
  muted: { color: colors.muted, fontSize: 13, textAlign: "center" },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  linkBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.md },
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
  chipContent: { gap: spacing.sm, marginTop: spacing.xs, paddingRight: spacing.md },
  chip: {
    flexShrink: 0,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  chipTxt: { fontSize: 13, color: colors.onSurfaceTertiary, fontWeight: "600" },
  chipTxtSelected: { color: colors.onSurfaceInverse },
  errorTxt: { color: colors.error, marginTop: spacing.sm, fontSize: 13 },
  submit: {
    marginTop: spacing.lg,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  submitTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 15 },
});
