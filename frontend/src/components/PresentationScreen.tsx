import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Linking,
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
import { Stack, router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { API_BASE_URL } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";

// -----------------------------------------------------------------------------
// PUBLIC presentation page for prospective client companies.
//
// This page is intentionally *unauthenticated*. It combines:
//   1. A commercial pitch (Qui sommes-nous, Nos services, Nos secteurs, Avantages)
//   2. A cost simulator: brut hourly rate × agency coefficient × hours = total cost
//   3. A CTA to contact the agency
//
// The agency will share URLs like https://<host>/entreprises (or /simulator or
// /presentation) with prospects.
// -----------------------------------------------------------------------------

const DEFAULT_COEF = 1.8;
const AGENCY_EMAIL = "adil.Kedjouti@slash-interim.com";
const AGENCY_PHONE = "07 45 37 74 39";

type Service = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
};

type Advantage = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
};

type Sector = {
  icon: keyof typeof Ionicons.glyphMap;
  name: string;
};

const SERVICES: Service[] = [
  {
    icon: "people-circle-outline",
    title: "Mise à disposition rapide",
    desc: "Intérimaires qualifiés disponibles en 24 à 48h, avec profils pré-vérifiés.",
  },
  {
    icon: "document-text-outline",
    title: "Gestion administrative",
    desc: "Contrats, DPAE, fiches de paie et attestations gérés de A à Z.",
  },
  {
    icon: "shield-checkmark-outline",
    title: "Conformité & assurance",
    desc: "Nous prenons en charge les cotisations, la responsabilité civile et le suivi légal.",
  },
  {
    icon: "cash-outline",
    title: "Facturation simplifiée",
    desc: "Une seule facture mensuelle, paiement en ligne sécurisé via Stripe.",
  },
];

const ADVANTAGES: Advantage[] = [
  {
    icon: "flash-outline",
    title: "Réactivité 24/7",
    desc: "Une demande urgente ? Nous mobilisons nos intérimaires en quelques heures.",
  },
  {
    icon: "star-outline",
    title: "Qualité vérifiée",
    desc: "Chaque candidat est évalué : CV, entretien, références et check documents.",
  },
  {
    icon: "trending-up-outline",
    title: "Tarif transparent",
    desc: "Un coefficient unique. Aucun frais caché. Vous savez ce que vous payez.",
  },
  {
    icon: "sync-outline",
    title: "Continuité assurée",
    desc: "En cas d'absence, nous vous proposons un remplaçant sans surcoût.",
  },
];

const SECTORS: Sector[] = [
  { icon: "restaurant-outline", name: "Restauration" },
  { icon: "bed-outline", name: "Hôtellerie" },
  { icon: "cube-outline", name: "Logistique" },
  { icon: "construct-outline", name: "BTP" },
  { icon: "hammer-outline", name: "Industrie" },
  { icon: "storefront-outline", name: "Vente" },
  { icon: "briefcase-outline", name: "Bureau" },
  { icon: "medkit-outline", name: "Santé" },
];

function parseNum(v: string, fallback = 0): number {
  const n = parseFloat(v.replace(",", "."));
  if (!isFinite(n) || n < 0) return fallback;
  return n;
}

function fmtEur(n: number): string {
  if (!isFinite(n)) return "—";
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(n);
}

export default function PresentationScreen() {
  // Simulator inputs
  const [rateInput, setRateInput] = useState("11.88"); // SMIC brut approx.
  const [hoursInput, setHoursInput] = useState("35");
  const [coef, setCoef] = useState<number>(DEFAULT_COEF);

  // Share modal
  const [shareVisible, setShareVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [publicUrl, setPublicUrl] = useState("");
  const scrollRef = useRef<ScrollView>(null);

  // Load agency coefficient (fallback to 1.80 if endpoint unreachable)
  const loadCoef = useCallback(async () => {
    try {
      const url = API_BASE_URL ? `${API_BASE_URL}/api/settings` : "/api/settings";
      const res = await fetch(url);
      if (res.ok) {
        const s = await res.json();
        if (s?.commission_coefficient && Number(s.commission_coefficient) >= 1) {
          setCoef(Number(s.commission_coefficient));
        }
      }
    } catch {
      // ignore — default stays
    }
  }, []);

  useEffect(() => {
    loadCoef();
  }, [loadCoef]);

  // Compute public URL (used for share button)
  useEffect(() => {
    let origin = "";
    if (typeof window !== "undefined" && window.location) {
      origin = window.location.origin;
    }
    if (!origin) origin = API_BASE_URL;
    setPublicUrl(`${origin}/entreprises`);
  }, []);

  // Compute cost
  const { rate, hours, hourlyCost, totalCost, monthlyCost } = useMemo(() => {
    const rate = parseNum(rateInput);
    const hours = parseNum(hoursInput);
    const hourlyCost = rate * coef;
    const totalCost = hourlyCost * hours;
    // Rough monthly (weekly hours × 4.33 weeks)
    const monthlyCost = hourlyCost * hours * 4.33;
    return { rate, hours, hourlyCost, totalCost, monthlyCost };
  }, [rateInput, hoursInput, coef]);

  const scrollToSimulator = () => {
    // Best-effort scroll — the ref is on the ScrollView, we use scrollTo.
    if (scrollRef.current) {
      // Simulator is roughly ~1400 px down. We'll use a big offset that works
      // on most viewport sizes; ScrollView clamps automatically.
      scrollRef.current.scrollTo({ y: 1600, animated: true });
    }
  };

  const contactEmail = () => {
    Linking.openURL(
      `mailto:${AGENCY_EMAIL}?subject=Demande%20de%20devis%20Slash%20Int%C3%A9rim&body=Bonjour%2C%0A%0AJe%20souhaite%20recevoir%20un%20devis%20pour...`
    ).catch(() => {});
  };

  const contactPhone = () => {
    Linking.openURL(`tel:${AGENCY_PHONE.replace(/\s/g, "")}`).catch(() => {});
  };

  const goToRegister = () => {
    router.push("/(auth)/register?role=company" as any);
  };

  const goToLogin = () => {
    router.push("/(auth)/login" as any);
  };

  const openShare = () => {
    setCopied(false);
    setShareVisible(true);
  };

  const copyUrl = async () => {
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && (navigator as any).clipboard?.writeText) {
        await (navigator as any).clipboard.writeText(publicUrl);
        ok = true;
      }
    } catch {}
    if (!ok && Platform.OS === "web" && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = publicUrl;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {}
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else if (Platform.OS !== "web") {
      Alert.alert("Lien", publicUrl);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ title: "Slash Intérim - Entreprises", headerShown: false }} />

      {/* Top brand bar */}
      <View style={styles.brandBar}>
        <View style={styles.brandLogo}>
          <Text style={styles.brandLogoTxt}>S</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandName}>Slash Intérim</Text>
          <Text style={styles.brandTagline}>Votre partenaire intérim de confiance</Text>
        </View>
        <Pressable
          testID="pres-share-btn"
          onPress={openShare}
          style={styles.iconBtn}
          hitSlop={12}
        >
          <Ionicons name="share-social-outline" size={22} color={colors.onSurfaceInverse} />
        </Pressable>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* HERO */}
        <View style={styles.hero}>
          <Text style={styles.heroKicker}>AGENCE D&apos;INTÉRIM</Text>
          <Text style={styles.heroTitle}>
            Trouvez l&apos;intérimaire qu&apos;il vous faut{"\n"}
            <Text style={{ color: colors.brandPrimary }}>en moins de 48h.</Text>
          </Text>
          <Text style={styles.heroSubtitle}>
            Restauration, hôtellerie, logistique, BTP, industrie… Nous mobilisons pour vous des
            profils vérifiés, avec toute la gestion administrative incluse.
          </Text>
          <View style={styles.heroCtas}>
            <Pressable
              testID="pres-cta-register"
              style={styles.primaryBtn}
              onPress={goToRegister}
            >
              <Ionicons name="business-outline" size={18} color={colors.onBrandPrimary} />
              <Text style={styles.primaryBtnTxt}>Créer mon compte entreprise</Text>
            </Pressable>
            <Pressable
              testID="pres-cta-simulate"
              style={styles.ghostBtn}
              onPress={scrollToSimulator}
            >
              <Ionicons name="calculator-outline" size={18} color={colors.onSurface} />
              <Text style={styles.ghostBtnTxt}>Simuler un coût</Text>
            </Pressable>
          </View>

          {/* KPI strip */}
          <View style={styles.kpis}>
            <View style={styles.kpi}>
              <Text style={styles.kpiVal}>48h</Text>
              <Text style={styles.kpiLbl}>Délai moyen</Text>
            </View>
            <View style={styles.kpiSep} />
            <View style={styles.kpi}>
              <Text style={styles.kpiVal}>×{coef.toFixed(2)}</Text>
              <Text style={styles.kpiLbl}>Coefficient</Text>
            </View>
            <View style={styles.kpiSep} />
            <View style={styles.kpi}>
              <Text style={styles.kpiVal}>8</Text>
              <Text style={styles.kpiLbl}>Secteurs</Text>
            </View>
          </View>
        </View>

        {/* QUI SOMMES-NOUS */}
        <Section title="Qui sommes-nous">
          <Text style={styles.body}>
            <Text style={{ fontWeight: "800" }}>Slash Intérim</Text> est une agence de mise à
            disposition de personnel intérimaire, à taille humaine et 100% digitale. Nous
            connectons les entreprises en tension avec des intérimaires qualifiés, disponibles et
            motivés — le tout via une plateforme mobile qui simplifie chaque étape&nbsp;: sélection,
            contrat, heures, facturation.
          </Text>
        </Section>

        {/* NOS SERVICES */}
        <Section title="Nos services">
          <View style={styles.grid}>
            {SERVICES.map((s) => (
              <View key={s.title} style={styles.card}>
                <View style={styles.cardIcon}>
                  <Ionicons name={s.icon} size={22} color={colors.brandPrimary} />
                </View>
                <Text style={styles.cardTitle}>{s.title}</Text>
                <Text style={styles.cardDesc}>{s.desc}</Text>
              </View>
            ))}
          </View>
        </Section>

        {/* NOS SECTEURS */}
        <Section title="Nos secteurs">
          <View style={styles.sectors}>
            {SECTORS.map((s) => (
              <View key={s.name} style={styles.sectorChip}>
                <Ionicons name={s.icon} size={16} color={colors.onBrandSecondary} />
                <Text style={styles.sectorChipTxt}>{s.name}</Text>
              </View>
            ))}
          </View>
        </Section>

        {/* AVANTAGES */}
        <Section title="Pourquoi choisir Slash Intérim">
          <View style={styles.grid}>
            {ADVANTAGES.map((a) => (
              <View key={a.title} style={styles.card}>
                <View style={styles.cardIcon}>
                  <Ionicons name={a.icon} size={22} color={colors.brandPrimary} />
                </View>
                <Text style={styles.cardTitle}>{a.title}</Text>
                <Text style={styles.cardDesc}>{a.desc}</Text>
              </View>
            ))}
          </View>
        </Section>

        {/* SIMULATEUR */}
        <Section
          title="Simulateur de coût"
          subtitle="Estimez en 10 secondes le coût d'un intérimaire pour votre entreprise."
        >
          <View style={styles.simCard}>
            {/* Rate */}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Taux horaire brut du candidat</Text>
              <View style={styles.inputWrap}>
                <TextInput
                  testID="sim-rate-input"
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={rateInput}
                  onChangeText={setRateInput}
                  placeholder="11.88"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.inputSuffix}>€/h</Text>
              </View>
              <Text style={styles.fieldHint}>
                Ex : SMIC brut ≈ 11,88 €/h. Ajustez selon le poste et l&apos;expérience.
              </Text>
            </View>

            {/* Hours */}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Nombre d&apos;heures par semaine</Text>
              <View style={styles.inputWrap}>
                <TextInput
                  testID="sim-hours-input"
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={hoursInput}
                  onChangeText={setHoursInput}
                  placeholder="35"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.inputSuffix}>h/sem.</Text>
              </View>
              <Text style={styles.fieldHint}>
                Temps plein = 35h. Mi-temps = 17,5h.
              </Text>
            </View>

            {/* Coefficient (read-only) */}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Coefficient agence</Text>
              <View style={[styles.inputWrap, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={styles.readonlyValue}>×{coef.toFixed(2)}</Text>
                <Text style={styles.inputSuffix}>fixe</Text>
              </View>
              <Text style={styles.fieldHint}>
                Inclut charges patronales, gestion administrative, assurance et marge agence.
              </Text>
            </View>

            {/* Results */}
            <View style={styles.resultBlock}>
              <ResultLine
                label="Coût horaire entreprise"
                value={fmtEur(hourlyCost)}
                highlight
                sub={`${fmtEur(rate)} × ${coef.toFixed(2)}`}
              />
              <ResultLine
                label={`Coût par semaine (${hours || 0}h)`}
                value={fmtEur(totalCost)}
              />
              <ResultLine
                label="Coût mensuel estimé (4,33 sem.)"
                value={fmtEur(monthlyCost)}
              />
            </View>

            <Pressable
              testID="sim-register-btn"
              onPress={goToRegister}
              style={[styles.primaryBtn, { marginTop: spacing.md }]}
            >
              <Ionicons name="business-outline" size={18} color={colors.onBrandPrimary} />
              <Text style={styles.primaryBtnTxt}>Créer mon compte entreprise</Text>
            </Pressable>
            <Pressable
              testID="sim-contact-btn"
              onPress={contactEmail}
              style={[styles.ghostBtn, { marginTop: spacing.sm }]}
            >
              <Ionicons name="mail-outline" size={18} color={colors.onSurface} />
              <Text style={styles.ghostBtnTxt}>Demander un devis personnalisé</Text>
            </Pressable>

            <Text style={styles.disclaimer}>
              Estimation indicative TTC hors TVA. Le tarif final peut varier selon les
              majorations (nuit, dimanche, jours fériés, heures sup.) et les indemnités
              spécifiques au poste.
            </Text>
          </View>
        </Section>

        {/* CONTACT + REGISTER CTA */}
        <View style={styles.contactBlock}>
          <Text style={styles.contactTitle}>Prêt à démarrer ?</Text>
          <Text style={styles.contactSubtitle}>
            Créez votre compte entreprise gratuitement en 1 minute et publiez votre première
            mission dès aujourd&apos;hui.
          </Text>

          <Pressable
            testID="contact-register-btn"
            onPress={goToRegister}
            style={[styles.primaryBtn, { alignSelf: "stretch" }]}
          >
            <Ionicons name="business-outline" size={18} color={colors.onBrandPrimary} />
            <Text style={styles.primaryBtnTxt}>Créer mon compte entreprise</Text>
          </Pressable>

          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orTxt}>ou</Text>
            <View style={styles.orLine} />
          </View>

          <View style={styles.contactActions}>
            <Pressable testID="contact-email-btn" onPress={contactEmail} style={styles.ghostBtn}>
              <Ionicons name="mail-outline" size={18} color={colors.onSurface} />
              <Text style={styles.ghostBtnTxt}>{AGENCY_EMAIL}</Text>
            </Pressable>
            <Pressable testID="contact-phone-btn" onPress={contactPhone} style={styles.ghostBtn}>
              <Ionicons name="call-outline" size={18} color={colors.onSurface} />
              <Text style={styles.ghostBtnTxt}>{AGENCY_PHONE}</Text>
            </Pressable>
          </View>

          <Pressable testID="pres-goto-login" onPress={goToLogin} style={styles.textBtn}>
            <Text style={styles.textBtnTxt}>Déjà client ? Se connecter</Text>
          </Pressable>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerTxt}>
            © {new Date().getFullYear()} Slash Intérim · Agence de mise à disposition de
            personnel intérimaire
          </Text>
        </View>
      </ScrollView>

      {/* Share modal */}
      <Modal
        visible={shareVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setShareVisible(false)}
      >
        <View style={styles.shareBackdrop}>
          <View style={styles.shareSheet}>
            <View style={styles.shareHeader}>
              <Text style={styles.shareTitle}>Partager cette page</Text>
              <Pressable onPress={() => setShareVisible(false)} testID="share-close">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            <Text style={styles.shareHint}>
              Envoyez ce lien à vos prospects. Ils accèdent à la présentation et au simulateur
              sans avoir besoin de compte.
            </Text>
            <TextInput
              testID="share-url-input"
              value={publicUrl}
              editable={false}
              selectTextOnFocus
              multiline
              style={styles.shareInput}
            />
            <View style={styles.shareActions}>
              <Pressable
                testID="share-copy-btn"
                onPress={copyUrl}
                style={[styles.shareBtn, styles.shareBtnPrimary]}
              >
                <Ionicons
                  name={copied ? "checkmark" : "copy-outline"}
                  size={16}
                  color={colors.onBrandPrimary}
                />
                <Text style={styles.shareBtnPrimaryTxt}>
                  {copied ? "Copié ✓" : "Copier le lien"}
                </Text>
              </Pressable>
              {Platform.OS === "web" && (
                <Pressable
                  testID="share-open-btn"
                  onPress={() => {
                    if (typeof window !== "undefined" && publicUrl) {
                      window.open(publicUrl, "_blank");
                    }
                  }}
                  style={[styles.shareBtn, styles.shareBtnSecondary]}
                >
                  <Ionicons name="open-outline" size={16} color={colors.onSurface} />
                  <Text style={styles.shareBtnSecondaryTxt}>Ouvrir</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      <View style={{ marginTop: spacing.md }}>{children}</View>
    </View>
  );
}

function ResultLine({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <View style={[styles.resultLine, highlight && styles.resultLineHighlight]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.resultLabel, highlight && styles.resultLabelHighlight]}>
          {label}
        </Text>
        {sub ? <Text style={styles.resultSub}>{sub}</Text> : null}
      </View>
      <Text style={[styles.resultValue, highlight && styles.resultValueHighlight]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  brandBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surfaceInverse,
  },
  brandLogo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  brandLogoTxt: { fontSize: 24, fontWeight: "900", color: colors.onBrandPrimary },
  brandName: { color: colors.onSurfaceInverse, fontSize: 16, fontWeight: "800" },
  brandTagline: { color: colors.onSurfaceInverse, opacity: 0.7, fontSize: 12 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },

  scroll: { paddingBottom: spacing.xxxl },

  // Hero
  hero: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
    backgroundColor: colors.surfaceInverse,
    gap: spacing.md,
  },
  heroKicker: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  heroTitle: {
    color: colors.onSurfaceInverse,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "900",
  },
  heroSubtitle: {
    color: colors.onSurfaceInverse,
    opacity: 0.8,
    fontSize: 14,
    lineHeight: 20,
  },
  heroCtas: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  kpis: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.1)",
  },
  kpi: { flex: 1, alignItems: "center" },
  kpiVal: { color: colors.brandPrimary, fontSize: 22, fontWeight: "900" },
  kpiLbl: { color: colors.onSurfaceInverse, opacity: 0.7, fontSize: 11, marginTop: 2 },
  kpiSep: { width: 1, height: 32, backgroundColor: "rgba(255,255,255,0.1)" },

  // Sections
  section: { paddingHorizontal: spacing.lg, marginTop: spacing.xl },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: colors.onSurface,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: colors.onSurfaceTertiary,
    marginTop: 4,
  },

  // Body copy
  body: { fontSize: 14, lineHeight: 22, color: colors.onSurface },

  // Grid cards (services / advantages)
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  card: {
    flexGrow: 1,
    flexBasis: 240,
    padding: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandSecondary,
    marginBottom: 4,
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  cardDesc: { fontSize: 13, color: colors.onSurfaceTertiary, lineHeight: 18 },

  // Sector chips
  sectors: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  sectorChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 13 },

  // Simulator
  simCard: {
    padding: spacing.lg,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  field: { gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  fieldHint: { fontSize: 11, color: colors.muted, marginTop: 2 },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    paddingVertical: Platform.OS === "ios" ? 14 : 10,
    fontSize: 16,
    color: colors.onSurface,
    fontWeight: "700",
  },
  inputSuffix: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  readonlyValue: {
    flex: 1,
    paddingVertical: Platform.OS === "ios" ? 14 : 12,
    fontSize: 16,
    color: colors.onSurface,
    fontWeight: "800",
  },

  resultBlock: {
    marginTop: spacing.sm,
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
  },
  resultLine: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  resultLineHighlight: {
    backgroundColor: colors.brandSecondary,
    borderBottomColor: colors.brandPrimary,
  },
  resultLabel: { fontSize: 13, color: colors.onSurfaceTertiary, fontWeight: "600" },
  resultLabelHighlight: { color: colors.onBrandSecondary, fontWeight: "800" },
  resultSub: { fontSize: 11, color: colors.muted, marginTop: 2 },
  resultValue: { fontSize: 16, color: colors.onSurface, fontWeight: "800" },
  resultValueHighlight: { color: colors.onBrandSecondary, fontSize: 20, fontWeight: "900" },

  disclaimer: {
    fontSize: 11,
    color: colors.muted,
    fontStyle: "italic",
    marginTop: spacing.sm,
    lineHeight: 16,
  },

  // Contact block
  contactBlock: {
    marginTop: spacing.xl,
    marginHorizontal: spacing.lg,
    padding: spacing.xl,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.lg,
    alignItems: "center",
    gap: spacing.sm,
  },
  contactTitle: {
    fontSize: 22,
    fontWeight: "900",
    color: colors.onSurfaceInverse,
    textAlign: "center",
  },
  contactSubtitle: {
    fontSize: 13,
    color: colors.onSurfaceInverse,
    opacity: 0.75,
    textAlign: "center",
    marginBottom: spacing.md,
  },
  contactActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    justifyContent: "center",
    alignSelf: "stretch",
  },
  orRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    alignSelf: "stretch",
    marginVertical: spacing.sm,
  },
  orLine: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.15)" },
  orTxt: { color: colors.onSurfaceInverse, opacity: 0.6, fontSize: 12, fontWeight: "700" },

  // Buttons
  primaryBtn: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  primaryBtnTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  ghostBtn: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ghostBtnTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  textBtn: {
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
  },
  textBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },

  footer: { marginTop: spacing.xl, alignItems: "center", paddingHorizontal: spacing.lg },
  footerTxt: { color: colors.muted, fontSize: 11, textAlign: "center" },

  // Share modal
  shareBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.lg,
  },
  shareSheet: {
    width: "100%",
    maxWidth: 480,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  shareHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shareTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  shareHint: { fontSize: 13, color: colors.onSurfaceTertiary, lineHeight: 18 },
  shareInput: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: 13,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    minHeight: 60,
  },
  shareActions: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    flexGrow: 1,
    justifyContent: "center",
  },
  shareBtnPrimary: { backgroundColor: colors.brandPrimary },
  shareBtnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 13 },
  shareBtnSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shareBtnSecondaryTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
});
