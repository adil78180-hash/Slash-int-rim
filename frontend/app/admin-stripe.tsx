import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";

type Payment = {
  id: string;
  invoice_id: string;
  invoice_number?: string;
  company_id?: string;
  company_name?: string;
  amount_cents: number;
  currency: string;
  status: string;
  failure_reason?: string;
  stripe_session_id?: string;
  stripe_payment_intent_id?: string;
};

type Stats = {
  counts: Record<string, number>;
  total_paid_eur: number;
  pending_eur: number;
};

function statusColor(s: string) {
  if (s === "succeeded") return colors.success;
  if (s === "failed") return colors.error;
  if (s === "completed") return "#635BFF";
  return colors.warning;
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    created: "Initié",
    completed: "En cours",
    succeeded: "Payé",
    failed: "Échoué",
  };
  return map[s] || s;
}

export default function AdminStripePaymentsPage() {
  const [items, setItems] = useState<Payment[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        api<{ items: Payment[] }>("/admin/payments"),
        api<Stats>("/admin/payments/stats"),
      ]);
      setItems(pRes.items);
      setStats(sRes);
    } catch {
      // silent
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Paiements Stripe</Text>
          <Text style={styles.subtitle}>{items.length} transaction(s)</Text>
        </View>
      </View>

      {stats && (
        <View style={styles.kpis}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Encaissé</Text>
            <Text style={[styles.kpiValue, { color: colors.success }]}>
              {stats.total_paid_eur.toFixed(2)} €
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>En attente</Text>
            <Text style={[styles.kpiValue, { color: colors.warning }]}>
              {stats.pending_eur.toFixed(2)} €
            </Text>
          </View>
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="card-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucun paiement Stripe</Text>
              <Text style={styles.emptySub}>
                Les paiements apparaîtront ici dès qu&apos;une entreprise
                cliquera sur &laquo; Payer maintenant &raquo; depuis une facture.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>
                    {item.invoice_number || item.invoice_id.slice(0, 8)}
                  </Text>
                  <Text style={styles.cardSub}>{item.company_name || "—"}</Text>
                </View>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + "22" }]}>
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.badgeTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>
              <View style={styles.amountRow}>
                <Text style={styles.amount}>
                  {(item.amount_cents / 100).toFixed(2)} €
                </Text>
                <Text style={styles.currencyBadge}>{item.currency.toUpperCase()}</Text>
              </View>
              {item.failure_reason ? (
                <Text style={styles.errTxt}>Erreur : {item.failure_reason}</Text>
              ) : null}
              {item.stripe_payment_intent_id ? (
                <Text style={styles.piTxt} numberOfLines={1}>
                  PI: {item.stripe_payment_intent_id}
                </Text>
              ) : null}
            </View>
          )}
        />
      )}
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
  backBtn: { padding: 6 },
  title: { fontSize: 22, fontWeight: "700", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  kpis: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  kpiCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  kpiValue: { fontSize: 20, fontWeight: "800", marginTop: 2 },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: 100 },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.onSurface, fontSize: 15, fontWeight: "700" },
  emptySub: { color: colors.muted, fontSize: 12, textAlign: "center" },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  cardTop: { flexDirection: "row", gap: spacing.sm, justifyContent: "space-between" },
  cardTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 14 },
  cardSub: { color: colors.muted, fontSize: 12 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: "flex-start",
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeTxt: { fontSize: 11, fontWeight: "700" },
  amountRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  amount: { color: colors.onSurface, fontSize: 18, fontWeight: "800" },
  currencyBadge: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  errTxt: { color: colors.error, fontSize: 12, marginTop: 4 },
  piTxt: { color: colors.muted, fontSize: 10, marginTop: 4, fontFamily: "monospace" },
});
