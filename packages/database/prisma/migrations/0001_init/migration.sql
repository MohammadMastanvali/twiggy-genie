-- Hand-written to match schema.prisma (Prisma schema-engine unavailable in the authoring sandbox).
-- Re-verify with `prisma migrate diff --from-migrations ... --to-schema-datamodel ...` on a normal machine.
CREATE TYPE "Diet" AS ENUM ('VEGETARIAN', 'JAIN', 'EGGETARIAN', 'NON_VEGETARIAN');
CREATE TYPE "DishDietType" AS ENUM ('VEG', 'EGG', 'NONVEG');
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

CREATE TABLE "User" (
  "id" TEXT NOT NULL, "fullName" TEXT NOT NULL, "email" TEXT NOT NULL, "passwordHash" TEXT NOT NULL,
  "city" TEXT NOT NULL, "deliveryAddress" TEXT, "deliveryLat" DOUBLE PRECISION, "deliveryLng" DOUBLE PRECISION,
  "diet" "Diet" NOT NULL DEFAULT 'VEGETARIAN', "allergens" TEXT[], "defaultBudget" DOUBLE PRECISION,
  "isEval" BOOLEAN NOT NULL DEFAULT false, "tokenVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE TABLE "Address" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "label" TEXT NOT NULL, "line" TEXT NOT NULL, "city" TEXT NOT NULL,
  "lat" DOUBLE PRECISION, "lng" DOUBLE PRECISION, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Address_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Address_userId_idx" ON "Address"("userId");

CREATE TABLE "Restaurant" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT, "city" TEXT NOT NULL, "cuisines" TEXT[],
  "rating" DOUBLE PRECISION, "lat" DOUBLE PRECISION, "lng" DOUBLE PRECISION,
  "prepMinutes" INTEGER NOT NULL DEFAULT 20, "isOpen" BOOLEAN NOT NULL DEFAULT true, "raw" JSONB NOT NULL,
  CONSTRAINT "Restaurant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Restaurant_city_idx" ON "Restaurant"("city");
CREATE INDEX "Restaurant_isOpen_idx" ON "Restaurant"("isOpen");
CREATE INDEX "Restaurant_rating_idx" ON "Restaurant"("rating");

CREATE TABLE "Dish" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT,
  "price" DOUBLE PRECISION NOT NULL, "cuisine" TEXT, "dietType" "DishDietType", "jainFriendly" BOOLEAN,
  "spiceLevel" INTEGER, "allergens" TEXT[], "allergensKnown" BOOLEAN NOT NULL DEFAULT false, "ingredients" TEXT[],
  "prepMinutes" INTEGER, "available" BOOLEAN NOT NULL DEFAULT true, "raw" JSONB NOT NULL,
  CONSTRAINT "Dish_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Dish_restaurantId_idx" ON "Dish"("restaurantId");
CREATE INDEX "Dish_price_idx" ON "Dish"("price");
CREATE INDEX "Dish_dietType_idx" ON "Dish"("dietType");

CREATE TABLE "Cart" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "restaurantId" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Cart_userId_key" ON "Cart"("userId");

CREATE TABLE "CartItem" (
  "id" TEXT NOT NULL, "cartId" TEXT NOT NULL, "dishId" TEXT NOT NULL, "quantity" INTEGER NOT NULL,
  CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CartItem_cartId_dishId_key" ON "CartItem"("cartId", "dishId");

CREATE TABLE "OrderConfirmation" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL, "cartHash" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL, "total" DOUBLE PRECISION NOT NULL, "etaMinutes" INTEGER NOT NULL DEFAULT 0,
  "distanceKm" DOUBLE PRECISION NOT NULL DEFAULT 0, "budgetCap" DOUBLE PRECISION,
  "requiresBudgetApproval" BOOLEAN NOT NULL DEFAULT false, "requiresHighValueApproval" BOOLEAN NOT NULL DEFAULT false,
  "expiresAt" TIMESTAMP(3) NOT NULL, "consumedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderConfirmation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrderConfirmation_tokenHash_key" ON "OrderConfirmation"("tokenHash");
CREATE INDEX "OrderConfirmation_userId_idx" ON "OrderConfirmation"("userId");

CREATE TABLE "Order" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "confirmationId" TEXT,
  "status" "OrderStatus" NOT NULL DEFAULT 'PLACED', "subtotal" DOUBLE PRECISION NOT NULL, "tax" DOUBLE PRECISION NOT NULL,
  "deliveryFee" DOUBLE PRECISION NOT NULL, "total" DOUBLE PRECISION NOT NULL, "etaMinutes" INTEGER NOT NULL,
  "distanceKm" DOUBLE PRECISION NOT NULL DEFAULT 0, "restaurantName" TEXT NOT NULL DEFAULT '',
  "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Order_confirmationId_key" ON "Order"("confirmationId");
CREATE INDEX "Order_userId_placedAt_idx" ON "Order"("userId", "placedAt");

CREATE TABLE "OrderItem" (
  "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "dishId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "unitPrice" DOUBLE PRECISION NOT NULL, "quantity" INTEGER NOT NULL,
  CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderStatusEvent" (
  "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "status" "OrderStatus" NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderStatusEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderStatusEvent_orderId_idx" ON "OrderStatusEvent"("orderId");

CREATE TABLE "EvalIntent" (
  "id" TEXT NOT NULL, "text" TEXT NOT NULL, "expected" JSONB, "raw" JSONB NOT NULL,
  CONSTRAINT "EvalIntent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Address" ADD CONSTRAINT "Address_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderConfirmation" ADD CONSTRAINT "OrderConfirmation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_confirmationId_fkey" FOREIGN KEY ("confirmationId") REFERENCES "OrderConfirmation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderStatusEvent" ADD CONSTRAINT "OrderStatusEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
