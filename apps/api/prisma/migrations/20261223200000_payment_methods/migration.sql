-- Which ways to pay the branch has switched on. Cash only, until a payment
-- company is connected (SC-3.4, SC-3.5).
ALTER TABLE "shop_settings" ADD COLUMN "paymentMethods" "PaymentMethod"[] DEFAULT ARRAY['COD']::"PaymentMethod"[];
