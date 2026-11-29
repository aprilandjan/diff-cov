function subtotal(items) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0)
}

function applyCoupon(total, coupon) {
  if (!coupon) return total
  if (coupon.expired) return total
  return total * (1 - coupon.percent / 100)
}

module.exports = { subtotal, applyCoupon }
