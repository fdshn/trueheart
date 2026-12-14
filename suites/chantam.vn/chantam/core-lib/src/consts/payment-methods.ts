/**
 * Phương thức thanh toán người bán nhận, khai trên tin rao bán `CLASSIFIED` (14/12/2026).
 *
 * **Chỉ là lời khai, không phải thanh toán** — cùng tinh thần với `ShipPayers`: tiền đi
 * ngoài hệ thống, hệ thống chỉ ghi người bán chấp nhận cách nào để người mua biết trước.
 * Không cổng thanh toán, không số tài khoản.
 */
export enum PaymentMethods {
  /** Tiền mặt khi giao/nhận. */
  CASH = 'CASH',
  /** Chuyển khoản ngân hàng. */
  BANK_TRANSFER = 'BANK_TRANSFER',
}
