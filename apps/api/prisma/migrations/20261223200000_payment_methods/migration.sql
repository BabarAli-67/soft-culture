-- Which ways to pay the branch has switched on. Cash only, until a payment
-- company is connected (, ).
ALTER TABLE "shop_settings" ADD COLUMN "paymentMethods" "PaymentMethod"[] DEFAULT ARRAY['COD']::"PaymentMethod"[];
