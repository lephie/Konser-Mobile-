import { useEffect, useState, useCallback } from 'react';
import { View, ScrollView, Pressable, ActivityIndicator, Alert, TextInput } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { T, Badge, Card, Row, Button } from '../../components/ui';
import { colors, statusConfig, getTierColor } from '../../constants/theme';
import { formatDate, formatTime, formatRupiah } from '../../lib/format';
import { orderApi } from '../../services/orderApi';
import { payOrder } from '../../services/payment';
import QrTicket from '../../components/QrTicket';

type Order = {
    id: number;
    status: 'pending' | 'paid' | 'cancelled' | 'expired';
    total_price: number | string;
    payment_method?: string | null;
    expires_at: string;
    seconds_left: number;
    concert: { id: number; title: string; date: string; venue: string; location: string };
    details: {
        id: number;
        quantity: number;
        unit_price: number | string;
        subtotal: number | string;
        tier: { id: number; name: string };
    }[];
};

type Ticket = {
    id: number;
    qr_code: string;
    status: 'unused' | 'used' | 'cancelled' | 'refund_pending' | 'refunded';
    check_in_at?: string | null;
    tier?: { id: number; name: string };
    detail?: {
        id: number;
        order_id: number;
        unit_price?: number | string;
        subtotal?: number | string;
    };
};

type Refund = {
    id: number;
    amount: number | string;
    reason: string;
    status: 'requested' | 'processing' | 'succeeded' | 'failed' | 'rejected';
    created_at: string;
    items?: {
        id: number;
        ticket_id: number;
        amount: number | string;
    }[];
};

const getRefundList = (data: any): Refund[] => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.data)) return data.data;
    return [];
};

const getList = (result: any): Ticket[] => {
    if (Array.isArray(result)) return result;
    if (Array.isArray(result?.items)) return result.items;
    if (Array.isArray(result?.rows)) return result.rows;
    return [];
};

export default function OrderDetail() {
    const { id, ticketId } = useLocalSearchParams<{ id: string; ticketId?: string }>();
    const r = useRouter();

    //refund state
    const [refunds, setRefunds] = useState<Refund[]>([]);
    const [selectedTickets, setSelectedTickets] = useState<number[]>([]);
    const [refundReason, setRefundReason] = useState('');
    const [submittingRefund, setSubmittingRefund] = useState(false);

    const [order, setOrder] = useState<Order | null>(null);
    const [tickets, setTickets] = useState<Ticket[]>([]);
    const [loading, setLoading] = useState(true);
    const [paying, setPaying] = useState(false);

        const fetchOrder = useCallback( async () => {
            try {
                setLoading(true);
                const result: Order = await orderApi.getById(Number(id));
                setOrder(result);
                
                // tickets only exist once the order is paid
                if (result.status === 'paid' && result.concert?.id) {
                    const all = getList(await orderApi.getTicketsByConcert(result.concert.id));

                    setTickets(all.filter((t) => t.detail?.order_id === result.id));

                    const refundResult = await orderApi.getRefunds(result.id);
                    setRefunds(getRefundList(refundResult));
                    setSelectedTickets([]);

                } else {
                    setTickets([]);
                    setRefunds([])
                }
            } catch (error: any) {
                Alert.alert('Gagal', error.message || 'Gagal mengambil detail pesanan');
            } finally {
                setLoading(false);
            }
        }, [id]);

    useEffect(() => {
        fetchOrder();
    }, [fetchOrder]);
        
    
useEffect(() => {
    const hasActiveRefund = refunds.some(
        refund =>
            refund.status === 'requested' ||
            refund.status === 'processing'
    );

    if (!hasActiveRefund || !order?.concert?.id) return;

    let active = true;

    const interval = setInterval(async () => {
        try {
            const [refundResult, ticketResult] = await Promise.all([
                orderApi.getRefunds(Number(id)),
                orderApi.getTicketsByConcert(order.concert.id)
            ]);

            if (!active) return;

            setRefunds(getRefundList(refundResult));

            const allTickets = getList(ticketResult);

            setTickets(
                allTickets.filter(
                    ticket => ticket.detail?.order_id === Number(id)
                )
            );

        } catch (error) {
            console.warn('Refund polling failed:', error);
        }
    }, 30000);

    return () => {
        active = false;
        clearInterval(interval);
    };
}, [refunds, id, order?.concert?.id]);

    const handlePay = async () => {
        if (!order) return;
        try {
            setPaying(true);
            const outcome = await payOrder(order.id);
            if (outcome === 'paid') {
                r.replace({ pathname: '/checkout/success', params: { orderId: String(order.id) } });
                return;
            }
            if (outcome === 'failed') Alert.alert('Pembayaran gagal', 'Pesanan dibatalkan atau expired');
            await fetchOrder();
        } catch (error: any) {
            Alert.alert('Pembayaran gagal', error.message || 'Tidak dapat membuka pembayaran');
        } finally {
            setPaying(false);
        }
    };

    const handleCancel = (orderId: number) => {
        Alert.alert('Batalkan Order?', 'Kuota tiket akan dilepas dan tidak bisa dikembalikan.', [
            { text: 'Tidak', style: 'cancel' },
            {
                text: 'Ya, Batalkan',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await orderApi.cancel(orderId);
                        Alert.alert('Berhasil', 'Order dibatalkan');
                        await fetchOrder();
                    } catch (err: any) {
                        Alert.alert('Gagal', err.message);
                    }
                },
            },
        ]);
    };

    const toggleRefundTicket = (ticketId: number) => {
    setSelectedTickets(current =>
        current.includes(ticketId)
            ? current.filter(id => id !== ticketId)
            : [...current, ticketId]
    );
};

const refundableTickets = tickets.filter(
    ticket => ticket.status === 'unused'
);

const refundAmount = refundableTickets
    .filter(ticket => selectedTickets.includes(ticket.id))
    .reduce(
        (total, ticket) =>
            total + Number(ticket.detail?.unit_price ?? 0),
        0
    );

const handleRefundRequest = () => {
    if (selectedTickets.length === 0) {
        Alert.alert('Pilih tiket', 'Pilih minimal satu tiket untuk refund.');
        return;
    }

    if (!refundReason.trim()) {
        Alert.alert('Alasan diperlukan', 'Masukkan alasan pengajuan refund.');
        return;
    }

    Alert.alert(
        'Konfirmasi Refund',
        `Ajukan refund untuk ${selectedTickets.length} tiket dengan estimasi ${formatRupiah(refundAmount)}?`,
        [
            { text: 'Kembali', style: 'cancel' },
            {
                text: 'Ajukan',
                onPress: async () => {
                    try {
                        setSubmittingRefund(true);

                        await orderApi.requestRefund(
                            order!.id,
                            selectedTickets,
                            refundReason.trim()
                        );

                        Alert.alert(
                            'Berhasil',
                            'Permintaan refund berhasil dikirim ke penyelenggara.'
                        );

                        setRefundReason('');
                        setSelectedTickets([]);
                        await fetchOrder();
                    } catch (error: any) {
                        Alert.alert(
                            'Gagal Mengajukan Refund',
                            error.message || 'Terjadi kesalahan.'
                        );
                    } finally {
                        setSubmittingRefund(false);
                    }
                },
            },
        ]
    );
};

    if (loading) {
        return (
            <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <T style={{ color: colors.muted, marginTop: 12 }}>Memuat pesanan...</T>
            </SafeAreaView>
        );
    }

    if (!order) {
        return (
            <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 20 }}>
                <T w="semibold" style={{ fontSize: 18, marginBottom: 12 }}>Pesanan tidak ditemukan</T>
                <Button title="Coba Lagi" onPress={fetchOrder} />
            </SafeAreaView>
        );
    }

    const concert = order.concert;
    const status = statusConfig[order.status];
    const usedCount = tickets.filter((t) => t.status === 'used').length;

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
                <Pressable onPress={() => r.back()}>
                    <Ionicons name="arrow-back" size={24} color="#fff" />
                </Pressable>
                <T w="semibold" style={{ fontSize: 17 }}>Detail Pesanan</T>
            </View>

            <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 30 }}>
                <Card style={{ marginBottom: 14 }}>
                    <Badge label={status?.label || order.status} color={status?.color || colors.muted} />
                    <T w="bold" style={{ fontSize: 19, marginTop: 12 }}>{concert?.title}</T>
                    <T style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>Order #{order.id}</T>

                    <View style={{ marginTop: 16, gap: 12 }}>
                        <Row l="Tanggal" r={`${formatDate(concert.date)} • ${formatTime(concert.date)}`} />
                        <Row l="Tempat" r={concert.venue} />
                        <Row l="Lokasi" r={concert.location} />
                        {order.payment_method ? <Row l="Metode" r={order.payment_method} /> : null}
                    </View>
                </Card>

                <Card style={{ marginBottom: 14 }}>
                    <T w="semibold" style={{ fontSize: 16, marginBottom: 14 }}>Detail Tiket</T>
                    {order.details?.map((item) => (
                        <View key={item.id} style={{ marginBottom: 14 }}>
                            <T w="semibold">{item.tier?.name || 'Tiket'}</T>
                            <Row
                                l={`${item.quantity} tiket × ${formatRupiah(Number(item.unit_price))}`}
                                r={formatRupiah(Number(item.subtotal))}
                            />
                        </View>
                    ))}
                    <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 12 }}>
                        <Row l="Total Pembayaran" r={formatRupiah(Number(order.total_price))} bold />
                    </View>
                </Card>

                {order.status === 'paid' && (
                    <>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                            <T w="semibold" style={{ fontSize: 16 }}>Tiket Kamu</T>
                            {tickets.length > 0 && (
                                <T style={{ color: colors.muted, fontSize: 12 }}>
                                    {usedCount}/{tickets.length} sudah check-in
                                </T>
                            )}
                        </View>

                        {tickets.length === 0 ? (
                            <Card style={{ marginBottom: 14 }}>
                                <T style={{ color: colors.muted, fontSize: 13 }}>
                                    Tiket sedang diterbitkan. Tarik ulang halaman ini sebentar lagi.
                                </T>
                            </Card>
                        ) : (
                            tickets.map((t, i) => (
                                <View key={t.id}>
                                    <QrTicket
                                        code={t.qr_code}
                                        tier={t.tier?.name ?? 'Tiket'}
                                        concert={concert.title}
                                        index={i + 1}
                                        tierId={getTierColor(t.tier?.name, t.tier?.id)}
                                        status={t.status}
                                        highlight={
                                            String(t.id) === ticketId ||
                                            selectedTickets.includes(t.id)
                                        }
                                        onPress={
                                            t.status === 'unused'
                                                ? () => toggleRefundTicket(t.id)
                                                : undefined
                                        }
                                    />
                                    {t.status === 'used' && t.check_in_at && (
                                        <T style={{ color: colors.muted, fontSize: 11, marginTop: -8, marginBottom: 14, textAlign: 'center' }}>
                                            Check-in {formatDate(t.check_in_at)} • {formatTime(t.check_in_at)}
                                        </T>
                                    )}
                                </View>
                            ))
                            
                        )}

                        {/* CUSTOMER REFUND */}
                        <Card style={{ marginTop: 8, marginBottom: 14 }}>
                            <T w="semibold" style={{ fontSize: 16 }}>
                                Pengajuan Refund
                            </T>

                            <T style={{ color: colors.muted, fontSize: 12, marginTop: 6, marginBottom: 14 }}>
                                Pilih tiket yang belum digunakan untuk mengajukan refund.
                                Pengajuan akan ditinjau oleh penyelenggara.
                            </T>

                            {refundableTickets.length > 0 ? (
                                <>
                                    {refundableTickets.map((ticket) => {
                                        const selected = selectedTickets.includes(ticket.id);

                                        return (
                                            <Pressable
                                                key={ticket.id}
                                                onPress={() => toggleRefundTicket(ticket.id)}
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    padding: 12,
                                                    marginBottom: 8,
                                                    borderRadius: 10,
                                                    borderWidth: 1,
                                                    borderColor: selected
                                                        ? colors.primary
                                                        : colors.border,
                                                    backgroundColor: selected
                                                        ? '#352632'
                                                        : colors.card2,
                                                }}
                                            >
                                                <View style={{ flex: 1 }}>
                                                    <T w="semibold">
                                                        {ticket.tier?.name ?? 'Tiket'}
                                                    </T>
                                                    <T style={{ color: colors.muted, fontSize: 11 }}>
                                                        Tiket #{ticket.id} • {formatRupiah(Number(ticket.detail?.unit_price ?? 0))}
                                                    </T>
                                                </View>

                                                <Ionicons
                                                    name={selected ? 'checkbox' : 'square-outline'}
                                                    size={22}
                                                    color={selected ? colors.primary : colors.muted}
                                                />
                                            </Pressable>
                                        );
                                    })}

                                    <T w="semibold" style={{ marginTop: 12, marginBottom: 8 }}>
                                        Alasan Refund
                                    </T>

                                    <TextInput
                                        value={refundReason}
                                        onChangeText={setRefundReason}
                                        placeholder="Jelaskan alasan pengajuan refund..."
                                        placeholderTextColor={colors.muted}
                                        multiline
                                        textAlignVertical="top"
                                        style={{
                                            minHeight: 90,
                                            borderWidth: 1,
                                            borderColor: colors.border,
                                            borderRadius: 10,
                                            padding: 12,
                                            color: colors.text,
                                            backgroundColor: colors.card2,
                                            fontSize: 13,
                                        }}
                                    />

                                    <View style={{
                                        borderTopWidth: 1,
                                        borderColor: colors.border,
                                        marginTop: 14,
                                        paddingTop: 14,
                                        marginBottom: 14,
                                    }}>
                                        <Row
                                            l={`${selectedTickets.length} tiket dipilih`}
                                            r={formatRupiah(refundAmount)}
                                            bold
                                        />
                                    </View>

                                    <Button
                                        title={submittingRefund ? 'Mengirim...' : 'Ajukan Refund'}
                                        onPress={handleRefundRequest}
                                        disabled={submittingRefund || selectedTickets.length === 0}
                                    />
                                </>
                            ) : (
                                <T style={{ color: colors.muted, fontSize: 13 }}>
                                    Tidak ada tiket yang tersedia untuk diajukan refund.
                                </T>
                            )}
                        </Card>

                        {/* REFUND HISTORY */}
                        {refunds.length > 0 && (
                            <Card style={{ marginBottom: 14 }}>
                                <T w="semibold" style={{ fontSize: 16, marginBottom: 14 }}>
                                    Riwayat Refund
                                </T>

                                {refunds.map(refund => {
                                    const config = {
                                        requested: { label: 'Menunggu Persetujuan', color: colors.warning },
                                        processing: { label: 'Sedang Diproses', color: colors.primary },
                                        succeeded: { label: 'Refund Berhasil', color: colors.success },
                                        failed: { label: 'Refund Gagal', color: colors.danger },
                                        rejected: { label: 'Ditolak', color: colors.danger },
                                    }[refund.status];

                                    return (
                                        <View
                                            key={refund.id}
                                            style={{
                                                paddingVertical: 12,
                                                borderBottomWidth: 1,
                                                borderColor: colors.border,
                                            }}
                                        >
                                            <Row
                                                l={`Refund #${refund.id}`}
                                                r={formatRupiah(Number(refund.amount))}
                                                bold
                                            />

                                            <View style={{ marginTop: 8 }}>
                                                <Badge
                                                    label={config.label}
                                                    color={config.color}
                                                />
                                            </View>

                                            <T style={{
                                                color: colors.muted,
                                                fontSize: 12,
                                                marginTop: 8,
                                            }}>
                                                Alasan: {refund.reason}
                                            </T>
                                        </View>
                                    );
                                })}
                            </Card>
                        )}

                    </>
                    
                )}



                {order.status === 'pending' && (
                    <>
                        <Card style={{ marginBottom: 14 }}>
                            <T w="semibold" style={{ marginBottom: 6 }}>Batas Pembayaran</T>
                            <T style={{ color: colors.muted, fontSize: 13 }}>
                                {order.seconds_left > 0
                                    ? `Sisa waktu ${Math.floor(order.seconds_left / 60)} menit ${order.seconds_left % 60} detik`
                                    : 'Waktu pembayaran telah habis'}
                            </T>
                        </Card>

                        <Button
                            title={paying ? 'Memproses...' : `Bayar ${formatRupiah(Number(order.total_price))}`}
                            onPress={handlePay}
                            disabled={paying || order.seconds_left <= 0}
                        />

                        <Pressable
                            onPress={() => handleCancel(order.id)}
                            style={{ marginTop: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: '#131313', borderWidth: 1, borderColor: '#DC2626', alignItems: 'center' }}
                        >
                            <T style={{ color: '#DC2626', fontSize: 13, fontWeight: '600' }}>Batalkan Pesanan</T>
                        </Pressable>
                    </>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}