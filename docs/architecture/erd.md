# Data model

The tables behind `apps/api/prisma/schema.prisma`. Update this page in the same pull request as the schema.

```mermaid
erDiagram
    Branch ||--o| ShopSettings : "is configured by"
    Branch ||--o{ ShopHours : "opens during"
    Branch ||--o| ShopOverride : "is switched by"
    Branch ||--o{ Category : "has"
    Category ||--o{ Product : "contains"
    Branch ||--o{ AddOnGroup : "has"
    AddOnGroup ||--o{ AddOnOption : "offers"
    Product ||--o{ ProductAddOnGroup : "is linked by"
    AddOnGroup ||--o{ ProductAddOnGroup : "is linked by"

    Branch {
        uuid id PK
        text slug UK
        text name
        timestamptz createdAt
        timestamptz updatedAt
    }
    ShopSettings {
        uuid branchId PK,FK
        text timezone
        text currency
        bigint deliveryRatePaisa "0 or more"
        numeric maxRadiusKm
        bigint minDeliveryFeePaisa "optional, 0 or more"
        bigint freeDeliveryOverPaisa "optional, 0 or more"
        integer taxBps
        bigint codCapPaisa "0 or more"
        boolean codOtpRequired
        integer prepTargetMinutes
        DeductionTrigger deductionTrigger
        timestamptz createdAt
        timestamptz updatedAt
    }
    ShopHours {
        uuid id PK
        uuid branchId FK
        smallint weekday UK
        time opensAt UK
        time closesAt
    }
    ShopOverride {
        uuid branchId PK,FK
        boolean isOpen
        timestamptz until "optional"
        timestamptz createdAt
        timestamptz updatedAt
    }
    Category {
        uuid id PK
        uuid branchId FK
        text slug UK
        text name
        integer sortOrder
        boolean isVisible
        boolean isArchived
        timestamptz createdAt
        timestamptz updatedAt
    }
    Product {
        uuid id PK
        uuid branchId FK
        uuid categoryId FK
        text slug UK
        text[] previousSlugs
        text name
        text description
        bigint basePricePaisa "0 or more"
        text[] tags
        Temperature temperature
        boolean caffeine
        text imageUrl
        integer sortOrder
        boolean isFeatured
        boolean isAvailable
        boolean isArchived
        boolean needsReview
        integer version
        timestamptz createdAt
        timestamptz updatedAt
    }
    AddOnGroup {
        uuid id PK
        uuid branchId FK
        text name
        AddOnGroupType type
        integer min
        integer max
        boolean required
        integer sortOrder
        boolean isArchived
        timestamptz createdAt
        timestamptz updatedAt
    }
    AddOnOption {
        uuid id PK
        uuid branchId FK
        uuid groupId FK
        text name
        bigint pricePaisa "0 or more"
        integer sortOrder
        boolean isAvailable
        boolean isArchived
        timestamptz createdAt
        timestamptz updatedAt
    }
    ProductAddOnGroup {
        uuid branchId FK
        uuid productId PK,FK
        uuid groupId PK,FK
        integer sortOrder
    }
```

## How to read it

- **PK** is a primary key, **FK** a link to another table and **UK** part of a unique rule. A slug is unique within its branch.
- **Money** is whole paisa: 65000 is Rs 650. The database refuses negative amounts.
- **Branch:** every table except `Branch` carries `branchId`. Links between tables include it, so the database refuses a product in another branch's category.
- **Archiving:** categories, products, add-on groups and options are archived, never deleted. The database refuses to delete a row that others point to.

## Opening hours

- `weekday` 1 is Monday and 7 is Sunday. Times are in the branch's timezone.
- A day can have several rows, for example around a break. A day without a row is closed.
- If `closesAt` is not later than `opensAt`, it is on the next day: 22:00–02:00 closes at 2 am. Equal times mean open for 24 hours.
- `ShopOverride` is the manual On/Off switch. It beats the weekly hours until `until`, or until the row is deleted when `until` is empty.
