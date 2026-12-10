-- CreateTable
CREATE TABLE "JobLease" (
    "name" VARCHAR(64) NOT NULL,
    "holder" VARCHAR(40) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobLease_pkey" PRIMARY KEY ("name")
);
