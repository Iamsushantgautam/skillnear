# SkillNear — Complete database dictionary

Snapshot: 2027-01-01T07:04:47.198Z (UTC). 33 collections; 1251 schema paths; 111 declared references; 36 logical links.

MongoDB document model, not SQL: _id identifies documents. Mongoose ref is a population hint, not enforced foreign key. Embedded paths are nested in the owning document; array cardinalities are per document. Duplicated legacy aliases are shown as declared, not treated as separate entities. No production records or secret values are included.

## 01 • Identity & provider

### User — \`users\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| name | String | yes | — |  |
| fullName | String | no | — |  |
| username | String | no | yes |  |
| email | String | yes | yes |  |
| password | String | yes | — |  |
| passwordChangedAt | Date | no | — |  |
| role | String | no | — |  enum: customer, provider, admin |
| activeMode | String | no | — |  enum: customer, provider |
| isEmailVerified | Boolean | no | — |  |
| isActive | Boolean | no | — |  |
| isBanned | Boolean | no | — |  |
| shopCreateLockAt | Date | no | — |  |
| phone | String | no | — |  |
| address.street | String | no | — |  |
| address.locality | String | no | — |  |
| address.city | String | no | — |  |
| address.state | String | no | — |  |
| address.zipCode | String | no | — |  |
| address.pincode | String | no | — |  |
| address.country | String | no | — |  |
| addresses | Array<embedded> | no | — |  |
| addresses.street | String | no | — |  |
| addresses.floor | String | no | — |  |
| addresses.landmark | String | no | — |  |
| addresses.locality | String | no | — |  |
| addresses.city | String | no | — |  |
| addresses.state | String | no | — |  |
| addresses.pincode | String | no | — |  |
| addresses.country | String | no | — |  |
| addresses.label | String | no | — |  |
| addresses.receiverName | String | no | — |  |
| addresses.receiverPhone | String | no | — |  |
| addresses.instructions | String | no | — |  |
| addresses.lat | Number | no | — |  |
| addresses.lng | Number | no | — |  |
| addresses.isDefault | Boolean | no | — |  |
| addresses.timestamp | Date | no | — |  |
| addresses._id | ObjectId | no | — |  |
| geoCoordinates.type | String | no | — |  enum: Point |
| geoCoordinates.coordinates | Array<Number> | no | — |  |
| locationHistory | Array<embedded> | no | — |  |
| locationHistory.latitude | Number | no | — |  |
| locationHistory.longitude | Number | no | — |  |
| locationHistory.address | String | no | — |  |
| locationHistory.city | String | no | — |  |
| locationHistory.state | String | no | — |  |
| locationHistory.pincode | String | no | — |  |
| locationHistory.timestamp | Date | no | — |  |
| locationHistory._id | ObjectId | no | — |  |
| addressHistory | Array<embedded> | no | — |  |
| addressHistory.street | String | no | — |  |
| addressHistory.floor | String | no | — |  |
| addressHistory.landmark | String | no | — |  |
| addressHistory.locality | String | no | — |  |
| addressHistory.city | String | no | — |  |
| addressHistory.state | String | no | — |  |
| addressHistory.pincode | String | no | — |  |
| addressHistory.country | String | no | — |  |
| addressHistory.label | String | no | — |  |
| addressHistory.receiverName | String | no | — |  |
| addressHistory.receiverPhone | String | no | — |  |
| addressHistory.instructions | String | no | — |  |
| addressHistory.lat | Number | no | — |  |
| addressHistory.lng | Number | no | — |  |
| addressHistory.isDefault | Boolean | no | — |  |
| addressHistory.timestamp | Date | no | — |  |
| addressHistory._id | ObjectId | no | — |  |
| loginSessions | Array<embedded> | no | — |  |
| loginSessions.sessionId | String | yes | — |  |
| loginSessions.refreshTokenHash | String | no | — | ; excluded from default selection |
| loginSessions.refreshExpiresAt | Date | no | — |  |
| loginSessions.revokedAt | Date | no | — |  |
| loginSessions.revokedReason | String | no | — |  |
| loginSessions.deviceName | String | no | — |  |
| loginSessions.browser | String | no | — |  |
| loginSessions.os | String | no | — |  |
| loginSessions.deviceType | String | no | — |  enum: mobile, tablet, desktop |
| loginSessions.loggedInAt | Date | no | — |  |
| loginSessions.lastActiveAt | Date | no | — |  |
| loginSessions._id | ObjectId | no | — |  |
| profileVersion | Number | no | — |  |
| avatar | String | no | — |  |
| profileImage | String | no | — |  |
| otp | String | no | — | ; excluded from default selection |
| otpExpiry | Date | no | — | ; excluded from default selection |
| otpAttempts | Number | no | — | ; excluded from default selection |
| otpLastSentAt | Date | no | — | ; excluded from default selection |
| pendingEmail | String | no | — |  |
| pendingEmailOtpHash | String | no | — | ; excluded from default selection |
| pendingEmailOtpExpiry | Date | no | — | ; excluded from default selection |
| pendingEmailOtpAttempts | Number | no | — | ; excluded from default selection |
| pendingEmailOtpLastSentAt | Date | no | — | ; excluded from default selection |
| serviceStartOtpHash | String | no | — | ; excluded from default selection |
| serviceStartOtpEncrypted | String | no | — | ; excluded from default selection |
| providerDetails.isApproved | Boolean | no | — |  |
| providerDetails.verificationStatus | String | no | — |  enum: unsubmitted, pending, verified, rejected |
| providerDetails.providerType | String | no | — |  enum: Shop, Services |
| providerDetails.title | String | no | — |  |
| providerDetails.about | String | no | — |  |
| providerDetails.experienceYears | Number | no | — |  |
| providerDetails.availability | Boolean | no | — |  |
| providerDetails.enabledBookingModes | Array<String> | no | — |  |
| providerDetails.profileVisible | Boolean | no | — |  |
| providerDetails.skills | Array<String> | no | — |  |
| providerDetails.qualifications | Array<String> | no | — |  |
| providerDetails.approvedProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| providerDetails.pendingProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| providerDetails.approvedSkills | Array<String> | no | — |  |
| providerDetails.pendingSkills | Array<String> | no | — |  |
| providerDetails.professionReviewStatus | String | no | — |  enum: none, pending, approved, rejected, needs_review |
| providerDetails.professionReviewNote | String | no | — |  |
| providerDetails.supportedPincodes | Array<String> | no | — |  |
| providerDetails.serviceLocations | Array<embedded> | no | — |  |
| providerDetails.serviceLocations.localityId | String | no | — |  |
| providerDetails.serviceLocations.state | String | no | — |  |
| providerDetails.serviceLocations.city | String | no | — |  |
| providerDetails.serviceLocations.pincode | String | no | — |  |
| providerDetails.serviceLocations.localityName | String | no | — |  |
| providerDetails.serviceLocations.radiusKm | Number | no | — |  |
| providerDetails.serviceLocations.coordinates.type | String | no | — |  enum: Point |
| providerDetails.serviceLocations.coordinates.coordinates | Array<Number> | no | — |  |
| providerDetails.serviceLocations._id | ObjectId | no | — |  |
| providerDetails.weeklySchedule | Array<embedded> | no | — |  |
| providerDetails.weeklySchedule.dayOfWeek | Number | no | — |  |
| providerDetails.weeklySchedule.isAvailable | Boolean | no | — |  |
| providerDetails.weeklySchedule.startHour | String | no | — |  |
| providerDetails.weeklySchedule.endHour | String | no | — |  |
| providerDetails.weeklySchedule._id | ObjectId | no | — |  |
| providerDetails.categoryConsultations | Array<embedded> | no | — |  |
| providerDetails.categoryConsultations.categoryId | ObjectId | no | — | Category |
| providerDetails.categoryConsultations.categorySlug | String | no | — |  |
| providerDetails.categoryConsultations.categoryName | String | no | — |  |
| providerDetails.categoryConsultations.professionId | ObjectId | no | — | ProviderProfession |
| providerDetails.categoryConsultations.professionName | String | no | — |  |
| providerDetails.categoryConsultations.enabled | Boolean | no | — |  |
| providerDetails.categoryConsultations.feeInPaise | Number | no | — |  |
| providerDetails.categoryConsultations.description | String | no | — |  |
| providerDetails.categoryConsultations._id | ObjectId | no | — |  |
| providerDetails.serviceAreas | Array<String> | no | — |  |
| providerDetails.shopName | String | no | — |  |
| providerDetails.ownerName | String | no | — |  |
| providerDetails.location | String | no | — |  |
| providerDetails.images | Array<String> | no | — |  |
| providerDetails.serviceName | String | no | — |  |
| providerDetails.serviceProviderName | String | no | — |  |
| providerDetails.liveLocation | String | no | — |  |
| providerDetails.shopDetails | String | no | — |  |
| providerDetails.shopAddress | String | no | — |  |
| providerDetails.selectedCategories | Array<String> | no | — |  |
| providerDetails.selectedCategoryIds | Array<ObjectId> | no | — | Category |
| providerDetails.selectedServices | Array<ObjectId> | no | — | Service |
| providerDetails.selectedOptions | Array<embedded> | no | — |  |
| providerDetails.selectedOptions.service | ObjectId | no | — | Service |
| providerDetails.selectedOptions.subServiceId | String | no | — | Service.subServices |
| providerDetails.selectedOptions.variantId | String | no | — | Service.variants / subServices.variants |
| providerDetails.selectedOptions.variantName | String | no | — |  |
| providerDetails.selectedOptions._id | ObjectId | no | — |  |
| providerDetails.categoryRequests | Array<embedded> | no | — |  |
| providerDetails.categoryRequests.categoryId | ObjectId | no | — | Category |
| providerDetails.categoryRequests.categorySlug | String | yes | — |  |
| providerDetails.categoryRequests.categoryName | String | no | — |  |
| providerDetails.categoryRequests.selectedServices | Array<ObjectId> | no | — | Service |
| providerDetails.categoryRequests.selectedOptions | Array<embedded> | no | — |  |
| providerDetails.categoryRequests.selectedOptions.service | ObjectId | no | — | Service |
| providerDetails.categoryRequests.selectedOptions.subServiceId | String | no | — | Service.subServices |
| providerDetails.categoryRequests.selectedOptions.variantId | String | no | — | Service.variants / subServices.variants |
| providerDetails.categoryRequests.selectedOptions.variantName | String | no | — |  |
| providerDetails.categoryRequests.selectedOptions._id | ObjectId | no | — |  |
| providerDetails.categoryRequests.categoryConsultations | Array<embedded> | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.categoryId | ObjectId | no | — | Category |
| providerDetails.categoryRequests.categoryConsultations.categorySlug | String | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.categoryName | String | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.professionId | ObjectId | no | — | ProviderProfession |
| providerDetails.categoryRequests.categoryConsultations.professionName | String | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.enabled | Boolean | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.feeInPaise | Number | no | — |  |
| providerDetails.categoryRequests.categoryConsultations.description | String | no | — |  |
| providerDetails.categoryRequests.categoryConsultations._id | ObjectId | no | — |  |
| providerDetails.categoryRequests.status | String | no | — |  enum: pending, approved, rejected |
| providerDetails.categoryRequests.rejectionReason | String | no | — |  |
| providerDetails.categoryRequests.requestedAt | Date | no | — |  |
| providerDetails.categoryRequests.reviewedAt | Date | no | — |  |
| providerDetails.categoryRequests.reviewedBy | ObjectId | no | — | User |
| providerDetails.categoryRequests._id | ObjectId | no | — |  |
| providerProfile | Mixed | no | — |  |
| favorites | Array<ObjectId> | no | — | Service |
| savedProviders | Array<ObjectId> | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"username": 1}, "unique": true, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"email": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"loginSessions.sessionId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"role": 1, "providerDetails.isApproved": 1, "providerDetails.availability": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.selectedCategoryIds": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.selectedServices": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.approvedProfessionIds": 1, "providerDetails.isApproved": 1, "providerDetails.availability": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.approvedSkills": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.enabledBookingModes": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerDetails.supportedPincodes": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"geoCoordinates": "2dsphere"}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"address.city": 1, "address.pincode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderApplication — \`providerApplications\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| userId | ObjectId | yes | — | User |
| applicationNumber | String | yes | — |  |
| revision | Number | no | — |  |
| parentApplicationId | ObjectId | no | — | ProviderApplication |
| isLatestRevision | Boolean | no | — |  |
| idempotencyKey | String | no | yes |  |
| personalDetails.fullName | String | no | — |  |
| personalDetails.email | String | no | — |  |
| personalDetails.phone | String | no | — |  |
| personalDetails.profileImage | String | no | — |  |
| personalDetails.businessName | String | no | — |  |
| professionalDetails.title | String | no | — |  |
| professionalDetails.experienceYears | Number | no | — |  |
| professionalDetails.description | String | no | — |  |
| serviceLocations | Array<embedded> | no | — |  |
| serviceLocations.localityId | String | yes | — |  |
| serviceLocations.state | String | yes | — |  |
| serviceLocations.city | String | yes | — |  |
| serviceLocations.pincode | String | yes | — |  |
| serviceLocations.localityName | String | yes | — |  |
| serviceLocations.radiusKm | Number | no | — |  |
| serviceLocations.coordinates.type | String | no | — |  enum: Point |
| serviceLocations.coordinates.coordinates | Array<Number> | no | — |  |
| documents | Array<embedded> | no | — |  |
| documents.docType | String | yes | — |  enum: aadhaar, pan, driving_licence, voter_id, skill_certificate, supporting_document |
| documents.label | String | no | — |  |
| documents.maskedId | String | no | — |  |
| documents.storageKey | String | yes | — | ; excluded from default selection |
| documents.mimeType | String | yes | — |  |
| documents.originalName | String | yes | — |  |
| documents.sizeBytes | Number | yes | — |  |
| documents.verificationStatus | String | no | — |  enum: pending, verified, rejected |
| documents.rejectionNote | String | no | — |  |
| documents.uploadedAt | Date | no | — |  |
| documents.verifiedAt | Date | no | — |  |
| documents.verifiedBy | ObjectId | no | — | User |
| documents._id | ObjectId | no | — |  |
| selectedOfferings | Array<embedded> | no | — |  |
| selectedOfferings.categoryId | ObjectId | yes | — | Category |
| selectedOfferings.categorySlug | String | yes | — |  |
| selectedOfferings.categoryName | String | yes | — |  |
| selectedOfferings.serviceGroupId | ObjectId | yes | — | Service |
| selectedOfferings.serviceGroupTitle | String | yes | — |  |
| selectedOfferings.subServiceId | String | no | — | Service.subServices |
| selectedOfferings.subServiceTitle | String | no | — |  |
| selectedOfferings.variantId | String | no | — | Service.variants / subServices.variants |
| selectedOfferings.variantTitle | String | no | — |  |
| selectedOfferings.bookingMode | String | no | — |  enum: FIXED_PRICE, HOURLY_PROVIDER, BOTH |
| selectedOfferings.fixedPriceInPaise | Number | no | — |  |
| selectedOfferings.proposedFixedPriceInPaise | Number | no | — |  |
| selectedOfferings.hourlyRateInPaise | Number | no | — |  |
| selectedOfferings.localityIds | Array<String> | no | — |  |
| selectedOfferings.qualificationStatus | String | no | — |  enum: pending, verified, rejected |
| selectedOfferings._id | ObjectId | no | — |  |
| selectedProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| selectedSkillKeys | Array<String> | no | — |  |
| approvedProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| categoryConsultations | Array<embedded> | no | — |  |
| categoryConsultations.categoryId | ObjectId | yes | — | Category |
| categoryConsultations.categorySlug | String | yes | — |  |
| categoryConsultations.categoryName | String | yes | — |  |
| categoryConsultations.professionId | ObjectId | no | — | ProviderProfession |
| categoryConsultations.professionName | String | no | — |  |
| categoryConsultations.enabled | Boolean | no | — |  |
| categoryConsultations.feeInPaise | Number | no | — |  |
| categoryConsultations.description | String | no | — |  |
| weeklySchedule | Array<embedded> | no | — |  |
| weeklySchedule.dayOfWeek | Number | yes | — |  |
| weeklySchedule.isAvailable | Boolean | no | — |  |
| weeklySchedule.startHour | String | no | — |  |
| weeklySchedule.endHour | String | no | — |  |
| termsAccepted | Boolean | no | — |  |
| accuracyConfirmed | Boolean | no | — |  |
| documentConsentAccepted | Boolean | no | — |  |
| status | String | no | — |  enum: DRAFT, PENDING_REVIEW, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, REJECTED |
| submittedAt | Date | no | — |  |
| reviewedAt | Date | no | — |  |
| reviewedBy | ObjectId | no | — | User |
| approvalDate | Date | no | — |  |
| reviewNotes | String | no | — |  |
| changeRequestReason | String | no | — |  |
| rejectionReason | String | no | — |  |
| auditLog | Array<embedded> | no | — |  |
| auditLog.action | String | yes | — |  |
| auditLog.actorId | ObjectId | no | — | User |
| auditLog.actorRole | String | no | — |  |
| auditLog.note | String | no | — |  |
| auditLog.at | Date | no | — |  |
| approvedSnapshot | Mixed | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"userId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"idempotencyKey": 1}, "unique": true, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"applicationNumber": 1, "revision": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"userId": 1, "status": 1, "isLatestRevision": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"userId": 1}, "unique": true, "partial": {"isLatestRevision": true, "status": {"$in": ["DRAFT", "PENDING_REVIEW", "UNDER_REVIEW", "CHANGES_REQUESTED"]}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"selectedOfferings.categoryId": 1, "selectedOfferings.serviceGroupId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"selectedProfessionIds": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceLocations.city": 1, "serviceLocations.pincode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceLocations.coordinates": "2dsphere"}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderProfession — \`providerProfessions\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| name | String | yes | — |  |
| nameNormalized | String | yes | — |  |
| slug | String | yes | — |  |
| description | String | no | — |  |
| icon | String | no | — |  |
| isActive | Boolean | no | — |  |
| sortOrder | Number | no | — |  |
| createdBy | ObjectId | no | — | User |
| updatedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"slug": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"nameNormalized": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"isActive": 1, "sortOrder": 1, "name": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderOffering — \`providerOfferings\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| providerId | ObjectId | yes | — | User |
| categoryId | ObjectId | yes | — | Category |
| serviceGroupId | ObjectId | no | — | Service |
| subServiceId | String | no | — | Service.subServices |
| variantId | String | no | — | Service.variants / subServices.variants |
| title | String | yes | — |  |
| description | String | no | — |  |
| hourlyRateInPaise | Number | yes | — |  |
| minimumBookingMinutes | Number | no | — |  |
| maximumBookingMinutes | Number | no | — |  |
| bookingIncrementMinutes | Number | no | — |  |
| supportedLocations | Array<String> | no | — |  |
| portfolioImages | Array<String> | no | — |  |
| isActive | Boolean | no | — |  |
| isModeratedHidden | Boolean | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"providerId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"categoryId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "isActive": 1, "isModeratedHidden": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"categoryId": 1, "isActive": 1, "isModeratedHidden": 1, "hourlyRateInPaise": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"supportedLocations": 1, "isActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderConsultation — \`providerConsultations\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| providerId | ObjectId | yes | — | User |
| professionId | ObjectId | no | — | ProviderProfession |
| professionName | String | no | — |  |
| categoryId | ObjectId | no | — | Category |
| categorySlug | String | no | — |  |
| categoryName | String | no | — |  |
| feeInPaise | Number | yes | — |  |
| description | String | no | — |  |
| enabled | Boolean | no | — |  |
| needsProfessionMapping | Boolean | no | — |  |
| legacySource | String | no | — |  enum: , categoryConsultations |
| migratedFromKey | String | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"providerId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "professionId": 1}, "unique": true, "partial": {"professionId": {"$type": "objectId"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "migratedFromKey": 1}, "unique": true, "partial": {"migratedFromKey": {"$type": "string", "$gt": ""}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "enabled": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"categoryId": 1, "professionId": 1, "enabled": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderOnboardingConfig — \`platform_settings\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| configKey | String | no | yes |  |
| requireIdentityDocument | Boolean | no | — |  |
| acceptedIdentityDocTypes | Array<String> | no | — |  |
| requireSkillCertificate | Boolean | no | — |  |
| allowReapplyAfterReject | Boolean | no | — |  |
| reapplyCooldownDays | Number | no | — |  |
| maxFileSizeMb | Number | no | — |  |
| retentionDaysAfterReject | Number | no | — |  |
| updatedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"configKey": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`

## 02 • Catalog & discovery

### Category — \`categories\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| name | String | yes | — |  |
| title | String | no | — |  |
| slug | String | yes | yes |  |
| description | String | no | — |  |
| image | String | no | — |  |
| secondaryImage | String | no | — |  |
| icon | String | no | — |  |
| displayOrder | Number | no | — |  |
| supportedLocations | Array<String> | no | — |  |
| isActive | Boolean | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"slug": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"isActive": 1, "displayOrder": 1, "name": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"supportedLocations": 1, "isActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### Service — \`services\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| provider | ObjectId | yes | — | User |
| title | String | yes | — |  |
| slug | String | no | — |  |
| category | String | yes | — |  |
| categoryId | ObjectId | no | — | Category |
| subCategory | String | no | — |  |
| unit | String | no | — |  |
| displayOrder | Number | no | — |  |
| supportedLocations | Array<String> | no | — |  |
| isCatalogManaged | Boolean | no | — |  |
| isConsultation | Boolean | no | — |  |
| consultationFeeCovers | String | no | — |  |
| eligibleProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| requiredSkillKeys | Array<String> | no | — |  |
| businessType | String | no | — |  enum: service, shop |
| targetGender | String | no | — |  enum: male, female, unisex |
| experience | Number | no | — |  |
| jobsCompleted | Number | no | — |  |
| description | String | yes | — |  |
| servicesIncluded | Array<String> | no | — |  |
| price | Number | no | — |  |
| basePricePaise | Number | no | — |  |
| currency | String | no | — |  |
| duration | String | no | — |  |
| estimatedDurationMinutes | Number | no | — |  |
| priceType | String | no | — |  enum: hourly, fixed, starting_at |
| variants | Array<embedded> | no | — |  |
| variants.name | String | yes | — |  |
| variants.title | String | no | — |  |
| variants.slug | String | no | — |  |
| variants.description | String | no | — |  |
| variants.image | String | no | — |  |
| variants.secondaryImage | String | no | — |  |
| variants.price | Number | no | — |  |
| variants.pricePaise | Number | no | — |  |
| variants.priceInPaise | Number | no | — |  |
| variants.duration | String | no | — |  |
| variants.durationMinutes | Number | no | — |  |
| variants.inclusions | Array<String> | no | — |  |
| variants.exclusions | Array<String> | no | — |  |
| variants.supportedLocations | Array<String> | no | — |  |
| variants.maxQuantity | Number | no | — |  |
| variants.isActive | Boolean | no | — |  |
| variants.isAvailable | Boolean | no | — |  |
| variants.displayOrder | Number | no | — |  |
| variants.professionOverride | Boolean | no | — |  |
| variants.eligibleProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| variants.requiredSkillKeys | Array<String> | no | — |  |
| variants._id | ObjectId | no | — |  |
| subServices | Array<embedded> | no | — |  |
| subServices.title | String | yes | — |  |
| subServices.slug | String | yes | — |  |
| subServices.image | String | no | — |  |
| subServices.secondaryImage | String | no | — |  |
| subServices.description | String | no | — |  |
| subServices.price | Number | no | — |  |
| subServices.pricePaise | Number | no | — |  |
| subServices.priceInPaise | Number | no | — |  |
| subServices.duration | String | no | — |  |
| subServices.durationMinutes | Number | no | — |  |
| subServices.inclusions | Array<String> | no | — |  |
| subServices.exclusions | Array<String> | no | — |  |
| subServices.supportedLocations | Array<String> | no | — |  |
| subServices.maxQuantity | Number | no | — |  |
| subServices.isActive | Boolean | no | — |  |
| subServices.isAvailable | Boolean | no | — |  |
| subServices.displayOrder | Number | no | — |  |
| subServices.professionOverride | Boolean | no | — |  |
| subServices.eligibleProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| subServices.requiredSkillKeys | Array<String> | no | — |  |
| subServices.variants | Array<embedded> | no | — |  |
| subServices.variants.name | String | yes | — |  |
| subServices.variants.title | String | no | — |  |
| subServices.variants.slug | String | no | — |  |
| subServices.variants.description | String | no | — |  |
| subServices.variants.image | String | no | — |  |
| subServices.variants.secondaryImage | String | no | — |  |
| subServices.variants.price | Number | no | — |  |
| subServices.variants.pricePaise | Number | no | — |  |
| subServices.variants.priceInPaise | Number | no | — |  |
| subServices.variants.duration | String | no | — |  |
| subServices.variants.durationMinutes | Number | no | — |  |
| subServices.variants.inclusions | Array<String> | no | — |  |
| subServices.variants.exclusions | Array<String> | no | — |  |
| subServices.variants.supportedLocations | Array<String> | no | — |  |
| subServices.variants.maxQuantity | Number | no | — |  |
| subServices.variants.isActive | Boolean | no | — |  |
| subServices.variants.isAvailable | Boolean | no | — |  |
| subServices.variants.displayOrder | Number | no | — |  |
| subServices.variants.professionOverride | Boolean | no | — |  |
| subServices.variants.eligibleProfessionIds | Array<ObjectId> | no | — | ProviderProfession |
| subServices.variants.requiredSkillKeys | Array<String> | no | — |  |
| subServices.variants._id | ObjectId | no | — |  |
| subServices._id | ObjectId | no | — |  |
| plans | Array<embedded> | no | — |  |
| plans.name | String | no | — |  |
| plans.price | Number | no | — |  |
| plans.description | String | no | — |  |
| plans.features | Array<String> | no | — |  |
| plans.deliveryTime | String | no | — |  |
| plans._id | ObjectId | no | — |  |
| images | Array<String> | no | — |  |
| secondaryImage | String | no | — |  |
| rating | Number | no | — |  |
| numReviews | Number | no | — |  |
| location.city | String | no | — |  |
| location.state | String | no | — |  |
| location.address | String | no | — |  |
| location.zipCode | String | no | — |  |
| location.isRemote | Boolean | no | — |  |
| shopDetails.openingTime | String | no | — |  |
| shopDetails.closingTime | String | no | — |  |
| shopDetails.isHomeDelivery | Boolean | no | — |  |
| shopDetails.isHomeService | Boolean | no | — |  |
| shopDetails.homeServiceFee | Number | no | — |  |
| shopDetails.shopType | String | no | — |  |
| shopDetails.shopAge | Number | no | — |  |
| shopDetails.googleMapsLink | String | no | — |  |
| shopDetails.area | String | no | — |  |
| shopDetails.publicPhone | String | no | — |  |
| geoCoordinates.type | String | no | — |  enum: Point |
| geoCoordinates.coordinates | Array<Number> | no | — |  |
| coveragePincodes | Array<String> | no | — |  |
| isActive | Boolean | no | — |  |
| isApproved | Boolean | no | — |  |
| moderationStatus | String | no | — |  enum: pending, approved, rejected |
| rejectionReason | String | no | — |  |
| pendingShopEdit.status | String | no | — |  enum: none, pending, rejected |
| pendingShopEdit.revision | Number | no | — |  |
| pendingShopEdit.submittedAt | Date | no | — |  |
| pendingShopEdit.reviewedAt | Date | no | — |  |
| pendingShopEdit.rejectionReason | String | no | — |  |
| pendingShopEdit.data | Mixed | no | — |  |
| isDeleted | Boolean | no | — |  |
| deletedAt | Date | no | — |  |
| deletedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"businessType": 1, "isDeleted": 1, "isApproved": 1, "isActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"categoryId": 1, "isActive": 1, "isApproved": 1, "displayOrder": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"categoryId": 1, "isConsultation": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"eligibleProfessionIds": 1, "isActive": 1, "isApproved": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"subServices.eligibleProfessionIds": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"subServices.variants.eligibleProfessionIds": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"supportedLocations": 1, "isActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"location.city": 1, "location.zipCode": 1, "isActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"slug": 1}, "unique": false, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"categoryId": 1, "slug": 1}, "unique": false, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"geoCoordinates": "2dsphere"}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ServiceDetail — \`serviceDetails\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| serviceId | ObjectId | yes | — | Service |
| subServiceId | String | yes | — | Service.subServices |
| displayDescription | String | no | — |  |
| galleryImages | Array<embedded> | no | — |  |
| galleryImages.url | String | yes | — |  |
| galleryImages.alt | String | no | — |  |
| galleryImages.isCover | Boolean | no | — |  |
| galleryImages.displayOrder | Number | no | — |  |
| galleryImages._id | ObjectId | no | — |  |
| coverBanner.enabled | Boolean | no | — |  |
| coverBanner.images | Array<embedded> | no | — |  |
| coverBanner.images.url | String | yes | — |  |
| coverBanner.images.alt | String | no | — |  |
| coverBanner.images.title | String | no | — |  |
| coverBanner.images.description | String | no | — |  |
| coverBanner.images.displayOrder | Number | no | — |  |
| coverBanner.images._id | ObjectId | no | — |  |
| howItWorks.visible | Boolean | no | — |  |
| howItWorks.title | String | no | — |  |
| howItWorks.displayOrder | Number | no | — |  |
| howItWorks.image | String | no | — |  |
| howItWorks.imagesEnabled | Boolean | no | — |  |
| howItWorks.images | Array<embedded> | no | — |  |
| howItWorks.images.url | String | yes | — |  |
| howItWorks.images.alt | String | no | — |  |
| howItWorks.images.title | String | no | — |  |
| howItWorks.images.description | String | no | — |  |
| howItWorks.images.displayOrder | Number | no | — |  |
| howItWorks.images._id | ObjectId | no | — |  |
| howItWorks.steps | Array<embedded> | no | — |  |
| howItWorks.steps.title | String | yes | — |  |
| howItWorks.steps.description | String | no | — |  |
| howItWorks.steps.image | String | no | — |  |
| howItWorks.steps.displayOrder | Number | no | — |  |
| howItWorks.steps._id | ObjectId | no | — |  |
| topTechnicians.visible | Boolean | no | — |  |
| topTechnicians.title | String | no | — |  |
| topTechnicians.displayOrder | Number | no | — |  |
| topTechnicians.image | String | no | — |  |
| topTechnicians.headline | String | no | — |  |
| topTechnicians.description | String | no | — |  |
| topTechnicians.showEligibleProviders | Boolean | no | — |  |
| ourPromises.visible | Boolean | no | — |  |
| ourPromises.title | String | no | — |  |
| ourPromises.displayOrder | Number | no | — |  |
| ourPromises.image | String | no | — |  |
| ourPromises.items | Array<embedded> | no | — |  |
| ourPromises.items.title | String | yes | — |  |
| ourPromises.items.description | String | no | — |  |
| ourPromises.items.icon | String | no | — |  |
| ourPromises.items.image | String | no | — |  |
| ourPromises.items.displayOrder | Number | no | — |  |
| ourPromises.items._id | ObjectId | no | — |  |
| faqs.visible | Boolean | no | — |  |
| faqs.title | String | no | — |  |
| faqs.displayOrder | Number | no | — |  |
| faqs.image | String | no | — |  |
| faqs.items | Array<embedded> | no | — |  |
| faqs.items.question | String | yes | — |  |
| faqs.items.answer | String | yes | — |  |
| faqs.items.displayOrder | Number | no | — |  |
| faqs.items._id | ObjectId | no | — |  |
| reviews.visible | Boolean | no | — |  |
| reviews.title | String | no | — |  |
| reviews.displayOrder | Number | no | — |  |
| updatedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"serviceId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceId": 1, "subServiceId": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`

### HeroConfig — \`hero_config\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| key | String | yes | yes |  |
| primaryCategories | Array<embedded> | no | — |  |
| primaryCategories.categoryId | ObjectId | yes | — | Category |
| primaryCategories.label | String | no | — |  |
| primaryCategories.displayOrder | Number | no | — |  |
| secondaryTitle | String | no | — |  |
| secondaryCategories | Array<embedded> | no | — |  |
| secondaryCategories.categoryId | ObjectId | yes | — | Category |
| secondaryCategories.label | String | no | — |  |
| secondaryCategories.displayOrder | Number | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"key": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`

### HomeSection — \`home_sections\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| title | String | yes | — |  |
| subtitle | String | no | — |  |
| sectionType | String | no | — |  enum: cards, images |
| hideTitle | Boolean | no | — |  |
| displayOrder | Number | no | — |  |
| isActive | Boolean | no | — |  |
| visibleCardsDesktop | Number | no | — |  |
| maxCards | Number | no | — |  |
| showArrows | Boolean | no | — |  |
| autoplay | Boolean | no | — |  |
| seeAllLabel | String | no | — |  |
| seeAllTo | String | no | — |  |
| imagePreference | String | no | — |  enum: primary, secondary, auto |
| hideWithoutImage | Boolean | no | — |  |
| cards | Array<embedded> | no | — |  |
| cards.itemType | String | yes | — |  enum: category, service, subService, variant |
| cards.categoryId | ObjectId | no | — | Category |
| cards.serviceId | ObjectId | no | — | Service |
| cards.subServiceId | String | no | — | Service.subServices |
| cards.variantId | String | no | — | Service.variants / subServices.variants |
| cards.customTitle | String | no | — |  |
| cards.customImage | String | no | — |  |
| cards.imagePreference | String | no | — |  enum: inherit, primary, secondary |
| cards.displayOrder | Number | no | — |  |
| cards.isActive | Boolean | no | — |  |
| cards._id | ObjectId | no | — |  |
| images | Array<embedded> | no | — |  |
| images.image | String | yes | — |  |
| images.alt | String | no | — |  |
| images.linkTo | String | no | — |  |
| images.displayOrder | Number | no | — |  |
| images.isActive | Boolean | no | — |  |
| images._id | ObjectId | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"isActive": 1, "displayOrder": 1, "createdAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### Cart — \`carts\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| user | ObjectId | yes | yes | User |
| items | Array<embedded> | no | — |  |
| items.categoryId | String | no | — | Category |
| items.serviceGroupId | String | no | — | Service |
| items.serviceId | String | yes | — | Service |
| items.subServiceId | String | no | — | Service.subServices |
| items.serviceTitle | String | no | — |  |
| items.subServiceTitle | String | no | — |  |
| items.variantTitle | String | no | — |  |
| items.leafName | String | no | — |  |
| items.image | String | no | — |  |
| items.secondaryImage | String | no | — |  |
| items.serviceImage | String | no | — |  |
| items.category | String | no | — |  |
| items.selectedLocation | String | no | — |  |
| items.providerId | String | no | — | User |
| items.providerName | String | no | — |  |
| items.variantId | String | no | — | Service.variants / subServices.variants |
| items.variantName | String | no | — |  |
| items.unitPrice | Number | yes | — |  |
| items.currency | String | no | — |  |
| items.duration | String | no | — |  |
| items.pricingBasis | String | no | — |  |
| items.isConsultation | Boolean | no | — |  |
| items.maxQuantity | Number | no | — |  |
| items.isAvailable | Boolean | no | — |  |
| items.quantity | Number | yes | — |  |
| version | Number | no | — |  |
| updatedByDeviceId | String | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"user": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`

### Review — \`reviews\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| user | ObjectId | yes | — | User |
| customerId | ObjectId | no | — | User |
| provider | ObjectId | yes | — | User |
| providerId | ObjectId | no | — | User |
| bookingId | ObjectId | no | — | Booking |
| service | ObjectId | no | — | Service |
| serviceId | ObjectId | no | — | Service |
| rating | Number | yes | — |  |
| comment | String | yes | — |  |
| images | Array<String> | no | — |  |
| moderationStatus | String | no | — |  enum: published, pending, hidden |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"service": 1, "moderationStatus": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"provider": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "service": 1}, "unique": true, "partial": {"service": {"$type": "objectId"}}, "sparse": false, "ttl": null}\`

## 03 • Booking & dispatch

### Booking — \`bookings\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| serviceOrderId | String | no | — |  |
| invoiceNumber | String | no | — |  |
| invoiceId | ObjectId | no | — | Invoice |
| invoiceIssued | Boolean | no | — |  |
| invoiceIssuedAt | Date | no | — |  |
| user | ObjectId | yes | — | User |
| customerId | ObjectId | no | — | User |
| bookingMode | String | no | — |  enum: FIXED_PRICE, HOURLY_PROVIDER |
| providerOfferingId | ObjectId | no | — | ProviderOffering |
| preferredProvider | ObjectId | no | — | User |
| bookingSource | String | no | — |  |
| service | ObjectId | no | — | Service |
| serviceTitleSnapshot | String | no | — |  |
| variantTitleSnapshot | String | no | — |  |
| hourlyRateInPaise | Number | no | — |  |
| durationMinutes | Number | no | — |  |
| scheduledStart | Date | no | — |  |
| scheduledEnd | Date | no | — |  |
| platformFeePaise | Number | no | — |  |
| discountPaise | Number | no | — |  |
| amountPaidPaise | Number | no | — |  |
| refundedPaise | Number | no | — |  |
| estimatedDurationMinutes | Number | no | — |  |
| rejectionReason | String | no | — |  |
| notes | String | no | — |  |
| provider | ObjectId | yes | — | User |
| notifiedProviders | Array<ObjectId> | no | — | User |
| declinedProviders | Array<ObjectId> | no | — | User |
| date | Date | yes | — |  |
| timeSlot | String | yes | — |  |
| address.street | String | no | — |  |
| address.locality | String | no | — |  |
| address.city | String | no | — |  |
| address.state | String | no | — |  |
| address.zipCode | String | no | — |  |
| address.pincode | String | no | — |  |
| address.googleMapLink | String | no | — |  |
| address.lat | Number | no | — |  |
| address.lng | Number | no | — |  |
| customerName | String | no | — |  |
| customerPhone | String | no | — |  |
| totalPrice | Number | yes | — |  |
| totalPricePaise | Number | no | — |  |
| currency | String | no | — |  |
| subtotal | Number | no | — |  |
| subtotalPaise | Number | no | — |  |
| tax | Number | no | — |  |
| taxPaise | Number | no | — |  |
| taxRate | Number | no | — |  |
| totalUnits | Number | no | — |  |
| items | Array<embedded> | no | — |  |
| items.serviceItemId | String | no | — |  |
| items.service | ObjectId | no | — | Service |
| items.isConsultation | Boolean | no | — |  |
| items.pricingBasis | String | no | — |  |
| items.categoryId | String | no | — | Category |
| items.category | String | no | — |  |
| items.serviceGroupId | String | no | — | Service |
| items.subServiceId | String | no | — | Service.subServices |
| items.subServiceTitle | String | no | — |  |
| items.serviceTitle | String | yes | — |  |
| items.variantId | String | yes | — | Service.variants / subServices.variants |
| items.variantTitle | String | no | — |  |
| items.variantName | String | yes | — |  |
| items.leafName | String | no | — |  |
| items.image | String | no | — |  |
| items.secondaryImage | String | no | — |  |
| items.unitPrice | Number | yes | — |  |
| items.unitPricePaise | Number | no | — |  |
| items.quantity | Number | yes | — |  |
| items.lineTotal | Number | yes | — |  |
| items.lineTotalPaise | Number | no | — |  |
| items.currency | String | no | — |  |
| items.duration | String | no | — |  |
| items.requiredSkillKeys | Array<String> | no | — |  |
| items.eligibleProfessionSnapshots | Array<embedded> | no | — |  |
| items.eligibleProfessionSnapshots.professionId | String | no | — | ProviderProfession |
| items.eligibleProfessionSnapshots.name | String | no | — |  |
| items.eligibleProfessionSnapshots.slug | String | no | — |  |
| items._id | ObjectId | no | — |  |
| assignedProfessionSnapshot | Embedded | no | — |  |
| assignedProfessionSnapshot.professionId | String | no | — | ProviderProfession |
| assignedProfessionSnapshot.name | String | no | — |  |
| assignedProfessionSnapshot.slug | String | no | — |  |
| assignedProfessionSnapshot._id | ObjectId | no | — |  |
| professionRequirementSnapshot | Array<Mixed> | no | — |  |
| idempotencyKey | String | no | — |  |
| status | String | no | — |  enum: pending, confirmed, in_progress, delivered, completed, revision_requested, cancelled |
| paymentMethod | String | yes | — |  |
| paymentStatus | String | no | — |  enum: pending, unpaid, paid, failed, refunded |
| paymentReference | String | no | — |  |
| paymentConfirmationSource | String | no | — |  |
| paymentGateway | String | no | — |  |
| paymentGatewayOrderId | String | no | — |  |
| paymentGatewayPaymentId | String | no | — |  |
| paymentGatewayAmountPaise | Number | no | — |  |
| paymentGatewayCurrency | String | no | — |  |
| paymentConfirmedAt | Date | no | — |  |
| paymentConfirmedBy | ObjectId | no | — | User |
| isDemoPayment | Boolean | no | — |  |
| demoPaymentReceiptId | String | no | — |  |
| demoPaymentAmountPaise | Number | no | — |  |
| demoPaymentMethod | String | no | — |  |
| demoPaymentStatus | String | no | — |  enum: , pending, paid, failed |
| paymentQrOrderId | String | no | — |  |
| paymentQrImageUrl | String | no | — |  |
| paymentQrExpiresAt | Date | no | — |  |
| paymentQrStatus | String | no | — |  enum: , pending, verified, failed, expired |
| paymentQrIsDemo | Boolean | no | — |  |
| recordType | String | no | — |  enum: LIVE, TEST |
| isArchived | Boolean | no | — |  |
| isDeleted | Boolean | no | — |  |
| deletionStatus | String | no | — |  enum: NONE, REFUND_PENDING, REFUND_FAILED, COMPLETED |
| deletionRefundId | String | no | — |  |
| deletionRefundStatus | String | no | — |  |
| deletionRefundAmountPaise | Number | no | — |  |
| deletionRequestedAt | Date | no | — |  |
| deletionCompletedAt | Date | no | — |  |
| deletionReason | String | no | — |  |
| deletedBy | ObjectId | no | — | User |
| activeSlotKey | String | no | — |  |
| archivedAt | Date | no | — |  |
| archivedBy | ObjectId | no | — | User |
| archiveReason | String | no | — |  |
| billingSnapshot | Mixed | no | — |  |
| ledgerRecordedAt | Date | no | — |  |
| ledgerAllocation | Mixed | no | — |  |
| testLedgerRecordedAt | Date | no | — |  |
| testLedgerAllocation | Mixed | no | — |  |
| serviceOtpHash | String | no | — | ; excluded from default selection |
| serviceOtpEncrypted | String | no | — | ; excluded from default selection |
| serviceOtpExpiry | Date | no | — | ; excluded from default selection |
| serviceOtpAttempts | Number | no | — | ; excluded from default selection |
| serviceOtpLastSentAt | Date | no | — | ; excluded from default selection |
| serviceOtpConsumedAt | Date | no | — | ; excluded from default selection |
| serviceOtpVerifiedAt | Date | no | — |  |
| startedAt | Date | no | — |  |
| acceptedAt | Date | no | — |  |
| searchExpiresAt | Date | no | — |  |
| searchPhase | String | no | — |  enum: SEARCHING, AWAITING_EXTENSION_DECISION, CLOSED |
| searchDurationSeconds | Number | no | — |  |
| searchExtensionDurationSeconds | Number | no | — |  |
| searchExtensionsUsed | Number | no | — |  |
| searchMaxExtensions | Number | no | — |  |
| searchDecisionTimeoutSeconds | Number | no | — |  |
| searchDecisionExpiresAt | Date | no | — |  |
| searchPausedAt | Date | no | — |  |
| expiredAt | Date | no | — |  |
| completedAt | Date | no | — |  |
| cancelledAt | Date | no | — |  |
| cancellationReason | String | no | — |  |
| cancellationDetails | Embedded | no | — | ; excluded from default selection |
| cancellationDetails.reasonCode | String | no | — |  |
| cancellationDetails.reasonLabel | String | no | — |  |
| cancellationDetails.customReason | String | no | — |  |
| cancellationDetails.cancelledBy | ObjectId | no | — | User |
| cancellationDetails.cancelledByRole | String | no | — |  |
| cancellationDetails.wasAssigned | Boolean | no | — |  |
| cancellationDetails.cancelledAt | Date | no | — |  |
| cancellationDetails._id | ObjectId | no | — |  |
| statusHistory | Array<embedded> | no | — |  |
| statusHistory.status | String | yes | — |  |
| statusHistory.at | Date | no | — |  |
| statusHistory.note | String | no | — |  |
| statusHistory._id | ObjectId | no | — |  |
| revisions | Array<embedded> | no | — |  |
| revisions.note | String | no | — |  |
| revisions.date | Date | no | — |  |
| revisions._id | ObjectId | no | — |  |
| deliveryProof | String | no | — |  |
| paymentMode | String | no | — |  |
| streamChannelType | String | no | — |  |
| streamChannelId | String | no | — |  |
| streamChatEnabled | Boolean | no | — |  |
| streamChatSyncError | String | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"bookingMode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"isArchived": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"isDeleted": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"deletionStatus": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"provider": 1, "status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"notifiedProviders": 1, "status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "searchExpiresAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "searchPhase": 1, "searchExpiresAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "searchPhase": 1, "searchDecisionExpiresAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"isArchived": 1, "status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"provider": 1, "bookingMode": 1, "scheduledStart": 1, "scheduledEnd": 1, "status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "bookingMode": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "idempotencyKey": 1}, "unique": true, "partial": {"idempotencyKey": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceOrderId": 1}, "unique": true, "partial": {"serviceOrderId": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"invoiceNumber": 1}, "unique": true, "partial": {"invoiceNumber": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"paymentGatewayOrderId": 1}, "unique": true, "partial": {"paymentGatewayOrderId": {"$type": "string", "$gt": ""}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"paymentGatewayPaymentId": 1}, "unique": true, "partial": {"paymentGatewayPaymentId": {"$type": "string", "$gt": ""}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"items.serviceItemId": 1}, "unique": true, "partial": {"items.serviceItemId": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"activeSlotKey": 1}, "unique": true, "partial": {"activeSlotKey": {"$type": "string"}}, "sparse": false, "ttl": null}\`

### BookingPaymentRecord — \`bookingpaymentrecords\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| bookingId | ObjectId | yes | yes | Booking |
| serviceOrderId | String | no | — |  |
| providerId | ObjectId | yes | — | User |
| customerId | ObjectId | no | — | User |
| amountPaise | Number | yes | — |  |
| currency | String | no | — |  |
| paymentMode | String | yes | — |  enum: Online, Cash |
| paymentMethod | String | no | — |  |
| paymentReference | String | yes | yes |  |
| confirmationSource | String | yes | — |  enum: SIMULATED_DEV_QR_COLLECTED, RAZORPAY_VERIFIED, BANK_VERIFIED, CASH_CONFIRMED |
| isSimulated | Boolean | no | — |  |
| ledgerMode | String | no | — |  enum: TEST, LIVE |
| confirmedAt | Date | yes | — |  |
| confirmedBy | ObjectId | yes | — | User |
| metadata | Mixed | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"bookingId": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"paymentReference": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"ledgerMode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### BookingMatchTrace — \`booking_match_traces\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| bookingId | ObjectId | no | — | Booking |
| serviceOrderId | String | no | — |  |
| customerId | ObjectId | no | — | User |
| customerLabel | String | no | — |  |
| categoryName | String | no | — |  |
| itemsSummary | Array<embedded> | no | — |  |
| itemsSummary.title | String | no | — |  |
| itemsSummary.variantName | String | no | — |  |
| itemsSummary.quantity | Number | no | — |  |
| bookingMode | String | no | — |  |
| locality | String | no | — |  |
| city | String | no | — |  |
| pincode | String | no | — |  |
| customerLocation.lat | Number | no | — |  |
| customerLocation.lng | Number | no | — |  |
| customerLocation.source | String | no | — |  enum: SELECTED_ADDRESS, UNAVAILABLE |
| searchRadiusKm | Number | no | — |  |
| retryCount | Number | no | — |  |
| matchStatus | String | no | — |  enum: SEARCHING, ACCEPTED, NO_PROVIDER_AVAILABLE, CANCELLED, EXPIRED |
| startedAt | Date | no | — |  |
| expiresAt | Date | no | — |  |
| acceptedAt | Date | no | — |  |
| closedAt | Date | no | — |  |
| distinctOfferedProviderIds | Array<String> | no | — | User |
| totalUniqueOffers | Number | no | — |  |
| offers | Array<embedded> | no | — |  |
| offers.providerId | String | yes | — | User |
| offers.providerName | String | no | — |  |
| offers.categoryName | String | no | — |  |
| offers.locality | String | no | — |  |
| offers.pincode | String | no | — |  |
| offers.distanceKm | Number | no | — |  |
| offers.coordinates | Embedded | no | — |  |
| offers.coordinates.lat | Number | no | — |  |
| offers.coordinates.lng | Number | no | — |  |
| offers.coordinateSource | String | no | — |  enum: CONFIGURED_SERVICE_AREA, LAST_KNOWN_GPS, DEMO_VIRTUAL, UNAVAILABLE |
| offers.status | String | no | — |  enum: ELIGIBLE, OFFER_CREATED, SENT, RECEIVED, DECLINED, EXPIRED, ACCEPTED, CLOSED |
| offers.offerCreatedAt | Date | no | — |  |
| offers.sentAt | Date | no | — |  |
| offers.acknowledgedAt | Date | no | — |  |
| offers.declinedAt | Date | no | — |  |
| offers.acceptedAt | Date | no | — |  |
| offers.closedAt | Date | no | — |  |
| offers.attempts | Number | no | — |  |
| offers.lastEventId | String | no | — |  |
| excludedCandidates | Array<embedded> | no | — |  |
| excludedCandidates.providerId | String | yes | — | User |
| excludedCandidates.providerName | String | no | — |  |
| excludedCandidates.categoryName | String | no | — |  |
| excludedCandidates.reasons | Array<String> | no | — |  |
| excludedCandidates.distanceKm | Number | no | — |  |
| acceptedSummary | Embedded | no | — |  |
| acceptedSummary.providerId | String | no | — | User |
| acceptedSummary.providerName | String | no | — |  |
| acceptedSummary.distanceKm | Number | no | — |  |
| acceptedSummary.acceptedAt | Date | no | — |  |
| acceptedSummary.uniqueProvidersOffered | Number | no | — |  |
| acceptedSummary.searchRadiusKm | Number | no | — |  |
| events | Array<embedded> | no | — |  |
| events.eventId | String | yes | — |  |
| events.type | String | yes | — |  |
| events.providerId | String | no | — | User |
| events.at | Date | no | — |  |
| events.note | String | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"bookingId": 1}, "unique": true, "partial": {"bookingId": {"$type": "objectId"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"matchStatus": 1, "startedAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"matchStatus": 1, "expiresAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"startedAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceOrderId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### BookingMessage — \`bookingMessages\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| bookingId | ObjectId | yes | — | Booking |
| senderId | ObjectId | yes | — | User |
| senderRole | String | yes | — |  enum: customer, provider |
| text | String | yes | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"bookingId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"bookingId": 1, "createdAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### SearchTimeoutConfig — \`search_timeout_configs\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| _id | String | no | — |  |
| defaultSearchDurationSeconds | Number | no | — |  |
| extensionDurationSeconds | Number | no | — |  |
| maxExtensions | Number | no | — |  |
| customerDecisionTimeoutSeconds | Number | no | — |  |
| updatedBy | ObjectId | no | — | User |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- No explicit schema indexes.

## 04 • Finance & settlement

### Invoice — \`invoices\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| invoiceNumber | String | yes | — |  |
| bookingId | ObjectId | yes | — | Booking |
| serviceId | String | yes | — | Service |
| customerId | ObjectId | yes | — | User |
| providerId | ObjectId | no | — | User |
| issuedAt | Date | yes | — |  |
| status | String | no | — |  enum: ISSUED, ADJUSTED, VOID |
| currency | String | no | — |  |
| issuer.businessName | String | no | — |  |
| issuer.supportEmail | String | no | — |  |
| issuer.address | String | no | — |  |
| issuer.gstin | String | no | — |  |
| customerSnapshot.name | String | no | — |  |
| customerSnapshot.email | String | no | — |  |
| customerSnapshot.address | String | no | — |  |
| providerSnapshot.name | String | no | — |  |
| providerSnapshot.professionName | String | no | — |  |
| providerSnapshot.professionSlug | String | no | — |  |
| categoryName | String | no | — |  |
| bookingMode | String | no | — |  enum: FIXED_PRICE, HOURLY_PROVIDER |
| serviceDate | Date | no | — |  |
| timeSlot | String | no | — |  |
| serviceLocation | String | no | — |  |
| serviceStartedAt | Date | no | — |  |
| serviceCompletedAt | Date | no | — |  |
| estimatedDurationMinutes | Number | no | — |  |
| actualDurationMinutes | Number | no | — |  |
| items | Array<embedded> | no | — |  |
| items.serviceItemId | String | no | — |  |
| items.serviceGroupId | String | no | — | Service |
| items.subServiceId | String | no | — | Service.subServices |
| items.variantId | String | no | — | Service.variants / subServices.variants |
| items.category | String | no | — |  |
| items.serviceImage | String | no | — |  |
| items.leafName | String | no | — |  |
| items.title | String | yes | — |  |
| items.variant | String | no | — |  |
| items.quantity | Number | yes | — |  |
| items.unitRatePaise | Number | yes | — |  |
| items.durationMinutes | Number | no | — |  |
| items.durationLabel | String | no | — |  |
| items.amountPaise | Number | yes | — |  |
| items.professionSnapshot | Array<embedded> | no | — |  |
| items.professionSnapshot.professionId | String | no | — | ProviderProfession |
| items.professionSnapshot.name | String | no | — |  |
| items.professionSnapshot.slug | String | no | — |  |
| subtotalPaise | Number | yes | — |  |
| discountPaise | Number | no | — |  |
| platformFeePaise | Number | no | — |  |
| taxPaise | Number | no | — |  |
| taxRate | Number | no | — |  |
| feeBreakdown | Array<embedded> | no | — |  |
| feeBreakdown.ruleKey | String | no | — |  |
| feeBreakdown.label | String | no | — |  |
| feeBreakdown.type | String | no | — |  |
| feeBreakdown.taxInclusion | String | no | — |  |
| feeBreakdown.amountPaise | Number | yes | — |  |
| totalDuePaise | Number | yes | — |  |
| amountPaidPaise | Number | no | — |  |
| outstandingPaise | Number | no | — |  |
| refundedPaise | Number | no | — |  |
| paymentMethod | String | no | — |  |
| paymentStatus | String | no | — |  |
| paymentReference | String | no | — |  |
| gatewayOrderId | String | no | — |  |
| gatewayPaymentId | String | no | — |  |
| gatewayRefundId | String | no | — |  |
| hiddenFromActive | Boolean | no | — |  |
| billingNotes | String | no | — |  |
| adjustments | Array<embedded> | no | — |  |
| adjustments.type | String | yes | — |  enum: refund, adjustment |
| adjustments.amountPaise | Number | yes | — |  |
| adjustments.reason | String | no | — |  |
| adjustments.reference | String | no | — |  |
| adjustments.createdAt | Date | no | — |  |
| adjustments.createdBy | ObjectId | no | — | User |
| adjustments._id | ObjectId | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"hiddenFromActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"invoiceNumber": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"bookingId": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"customerId": 1, "issuedAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "issuedAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderLedgerEntry — \`provider_ledger_entries\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| eventId | String | yes | — |  |
| providerId | ObjectId | yes | — | User |
| bookingId | ObjectId | no | — | Booking |
| serviceId | String | no | — | Service / service order reference (verify application semantics) |
| settlementId | ObjectId | no | — | ProviderSettlement |
| withdrawalId | ObjectId | no | — | Withdrawal |
| transactionRef | String | no | — |  |
| gatewayOrderId | String | no | — |  |
| gatewayPaymentId | String | no | — |  |
| gatewayRefundId | String | no | — |  |
| hiddenFromActive | Boolean | no | — |  |
| entryType | String | yes | — |  enum: BOOKING_CASH_COLLECTED, BOOKING_ONLINE_COLLECTED, COMPANY_DUE_ACCRUED, COMPANY_DUE_OFFSET_ONLINE, PROVIDER_NET_EARNING_CREDITED, ONLINE_PAYOUT_CREDITED, SETTLEMENT_PAYMENT_VERIFIED, WITHDRAWAL_RESERVED, WITHDRAWAL_PAID, WITHDRAWAL_REVERSED, REFUND_ADJUSTMENT, ADMIN_ADJUSTMENT |
| ledgerMode | String | no | — |  enum: LIVE, TEST |
| bucket | String | yes | — |  enum: CASH_COLLECTED, NET_EARNINGS, COMPANY_DUES, ONLINE_PAYOUT, SETTLEMENT_PAID, WITHDRAWALS_PAID |
| direction | String | yes | — |  enum: CREDIT, DEBIT |
| amountPaise | Number | yes | — |  |
| currency | String | no | — |  |
| breakdown | Array<embedded> | no | — |  |
| breakdown.ruleKey | String | no | — |  |
| breakdown.ruleName | String | no | — |  |
| breakdown.type | String | no | — |  |
| breakdown.amountPaise | Number | yes | — |  |
| breakdown.payer | String | no | — |  |
| breakdown.recipient | String | no | — |  |
| breakdown.remittedBy | String | no | — |  |
| notes | String | no | — |  |
| createdBy | ObjectId | no | — | User |
| metadata | Mixed | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"hiddenFromActive": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"ledgerMode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"eventId": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "ledgerMode": 1, "hiddenFromActive": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "ledgerMode": 1, "bucket": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "ledgerMode": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "bucket": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"gatewayPaymentId": 1}, "unique": false, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"gatewayOrderId": 1}, "unique": false, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"bookingId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"serviceId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"settlementId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### ProviderSettlement — \`provider_settlements\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| settlementNumber | String | yes | — |  |
| receiptNumber | String | no | — |  |
| providerId | ObjectId | yes | — | User |
| ledgerMode | String | no | — |  enum: LIVE, TEST |
| amountPaise | Number | yes | — |  |
| currency | String | no | — |  |
| outstandingBeforePaise | Number | yes | — |  |
| outstandingAfterPaise | Number | no | — |  |
| settlementType | String | no | — |  enum: FULL, PARTIAL, MANUAL_RECONCILED |
| status | String | no | — |  enum: CREATED, PENDING, PAID, FAILED, CANCELLED, EXPIRED |
| gateway | String | no | — |  enum: RAZORPAY, SANDBOX_SIGNED, MANUAL_ADMIN |
| gatewayOrderId | String | no | — |  |
| gatewayPaymentId | String | no | — |  |
| gatewaySignature | String | no | — | ; excluded from default selection |
| idempotencyKey | String | no | — |  |
| failureReason | String | no | — |  |
| notes | String | no | — |  |
| paidAt | Date | no | — |  |
| expiresAt | Date | no | — |  |
| cancelledAt | Date | no | — |  |
| expiredAt | Date | no | — |  |
| verifiedAt | Date | no | — |  |
| verifiedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"ledgerMode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"settlementNumber": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "ledgerMode": 1, "status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "ledgerMode": 1, "amountPaise": 1}, "unique": true, "partial": {"status": {"$in": ["CREATED", "PENDING"]}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"gatewayOrderId": 1}, "unique": true, "partial": {"gatewayOrderId": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"gatewayPaymentId": 1}, "unique": true, "partial": {"gatewayPaymentId": {"$type": "string"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"providerId": 1, "idempotencyKey": 1}, "unique": true, "partial": {"idempotencyKey": {"$type": "string"}}, "sparse": false, "ttl": null}\`

### Withdrawal — \`withdrawals\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| user | ObjectId | yes | — | User |
| providerId | ObjectId | no | — | User |
| amount | Number | yes | — |  |
| amountPaise | Number | no | — |  |
| currency | String | no | — |  |
| ledgerMode | String | no | — |  enum: LIVE, TEST |
| status | String | no | — |  enum: pending, approved, processing, paid, successful, rejected, cancelled |
| method | String | yes | — |  |
| payoutMethodReference | String | no | — |  |
| details | String | yes | — |  |
| transactionReference | String | no | — |  |
| idempotencyKey | String | no | — |  |
| requestedAt | Date | no | — |  |
| processedAt | Date | no | — |  |
| processedBy | ObjectId | no | — | User |
| rejectionReason | String | no | — |  |
| cancelledAt | Date | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"ledgerMode": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "ledgerMode": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"user": 1, "idempotencyKey": 1}, "unique": true, "partial": {"idempotencyKey": {"$type": "string"}}, "sparse": false, "ttl": null}\`

### FinanceLock — \`finance_locks\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| _id | String | yes | — |  |
| seq | Number | no | — |  |
| updatedAt | Date | no | — |  |

Indexes:
- No explicit schema indexes.

### BillingRule — \`billing_rules\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| ruleKey | String | yes | — |  |
| version | Number | no | — |  |
| name | String | yes | — |  |
| description | String | no | — |  |
| type | String | yes | — |  enum: GST, TAX, PLATFORM_FEE, COMMISSION, SERVICE_CHARGE, HANDLING_FEE, CUSTOM_FEE |
| valueType | String | yes | — |  enum: PERCENTAGE, FIXED_PAISE |
| rateBps | Number | no | — |  |
| fixedPaise | Number | no | — |  |
| calculationBase | String | no | — |  enum: ITEM_SUBTOTAL, TAXABLE_SUBTOTAL, CUSTOMER_PRE_TAX, TOTAL_INCLUDING_FEES |
| taxInclusion | String | no | — |  enum: EXCLUSIVE, INCLUSIVE |
| payer | String | no | — |  enum: CUSTOMER, PROVIDER, COMPANY |
| recipient | String | no | — |  enum: COMPANY, TAX_AUTHORITY, PROVIDER |
| remittedBy | String | no | — |  enum: COMPANY, PROVIDER, NONE |
| scope | Embedded | no | — |  |
| scope.level | String | no | — |  enum: GLOBAL, CATEGORY, SERVICE, LOCATION |
| scope.categoryIds | Array<ObjectId> | no | — | Category |
| scope.serviceIds | Array<ObjectId> | no | — | Service |
| scope.cities | Array<String> | no | — |  |
| scope.pincodes | Array<String> | no | — |  |
| scope.bookingModes | Array<String> | no | — |  |
| priority | Number | no | — |  |
| conflictGroup | String | no | — |  |
| effectiveFrom | Date | no | — |  |
| effectiveTo | Date | no | — |  |
| status | String | no | — |  enum: DRAFT, PUBLISHED, INACTIVE, ARCHIVED |
| publishedAt | Date | no | — |  |
| publishedBy | ObjectId | no | — | User |
| updatedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"ruleKey": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1, "priority": 1, "effectiveFrom": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"scope.level": 1, "status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### BillingRuleVersion — \`billing_rule_versions\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| ruleId | ObjectId | yes | — | BillingRule |
| ruleKey | String | yes | — |  |
| version | Number | yes | — |  |
| action | String | yes | — |  enum: PUBLISHED, DEACTIVATED, ARCHIVED |
| snapshot | Mixed | yes | — |  |
| changedBy | ObjectId | no | — | User |
| reason | String | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"ruleId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"ruleId": 1, "version": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"ruleKey": 1, "version": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### BillingSettings — \`billing_settings\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| _id | String | no | — |  |
| version | Number | no | — |  |
| settlementRestrictionEnabled | Boolean | no | — |  |
| maxOutstandingDuePaise | Number | no | — |  |
| warningThresholdPaise | Number | no | — |  |
| allowPartialSettlement | Boolean | no | — |  |
| minPartialSettlementPaise | Number | no | — |  |
| defaultCustomerTaxBps | Number | no | — |  |
| defaultProviderCommissionBps | Number | no | — |  |
| currency | String | no | — |  |
| updatedBy | ObjectId | no | — | User |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- No explicit schema indexes.

### BillingAuditLog — \`billing_audit_logs\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| action | String | yes | — |  |
| entityType | String | yes | — |  enum: BILLING_RULE, BILLING_SETTINGS, PROVIDER_SETTLEMENT, LEDGER, REFUND, BOOKING_BILLING, REMINDER, BOOKING, RECONCILIATION |
| entityId | String | no | — | Polymorphic entity (by entityType) |
| actorId | ObjectId | no | — | User |
| actorRole | String | no | — |  |
| reason | String | no | — |  |
| before | Mixed | no | — |  |
| after | Mixed | no | — |  |
| metadata | Mixed | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"action": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"entityType": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"entityType": 1, "entityId": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

## 05 • Support & notification

### SupportThread — \`supportThreads\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| ticketNumber | String | no | — |  |
| bookingId | ObjectId | no | — | Booking |
| customerId | ObjectId | yes | — | User |
| clientRequestId | String | no | — |  |
| subject | String | no | — |  |
| issueCode | String | no | — |  |
| issueLabel | String | no | — |  |
| status | String | no | — |  enum: open, resolved |
| lastMessageText | String | no | — |  |
| lastMessageSenderRole | String | no | — |  enum: , customer, admin |
| lastMessageAt | Date | no | — |  |
| unreadForAdmin | Number | no | — |  |
| unreadForCustomer | Number | no | — |  |
| resolvedAt | Date | no | — |  |
| resolvedBy | ObjectId | no | — | User |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"customerId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"bookingId": 1, "customerId": 1}, "unique": true, "partial": {"bookingId": {"$type": "objectId"}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"customerId": 1, "clientRequestId": 1}, "unique": true, "partial": {"clientRequestId": {"$type": "string", "$gt": ""}}, "sparse": false, "ttl": null}\`
- \`{"keys": {"ticketNumber": 1}, "unique": false, "partial": null, "sparse": true, "ttl": null}\`
- \`{"keys": {"status": 1, "lastMessageAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### SupportMessage — \`supportMessages\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| threadId | ObjectId | yes | — | SupportThread |
| bookingId | ObjectId | no | — | Booking |
| senderId | ObjectId | yes | — | User |
| senderRole | String | yes | — |  enum: customer, admin |
| text | String | yes | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"threadId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"bookingId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"threadId": 1, "createdAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

### Notification — \`notifications\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| recipient | ObjectId | yes | — | User |
| userId | ObjectId | no | — | User |
| sender | ObjectId | no | — | User |
| appType | String | no | — |  enum: CUSTOMER, PROVIDER, ADMIN, ALL |
| eventId | String | no | — |  |
| pushStatus | String | no | — |  enum: pending, sent, skipped, failed |
| meta | Mixed | no | — |  |
| type | String | yes | — |  enum: booking_request, booking_accepted, booking_rejected, booking_update, payment_confirmed, provider_approved, withdrawal_status, system, new_message, service_update |
| title | String | yes | — |  |
| message | String | yes | — |  |
| relatedEntityId | String | no | — | Polymorphic entity (by relatedEntityType) |
| relatedEntityType | String | no | — |  |
| link | String | no | — |  |
| isRead | Boolean | no | — |  |
| readAt | Date | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"appType": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"recipient": 1, "isRead": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"recipient": 1, "appType": 1, "isRead": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"appType": 1, "type": 1, "relatedEntityType": 1, "relatedEntityId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"userId": 1, "isRead": 1, "createdAt": -1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"eventId": 1}, "unique": true, "partial": {"eventId": {"$type": "string"}}, "sparse": false, "ttl": null}\`

### PushSubscription — \`pushSubscriptions\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| userId | ObjectId | yes | — | User |
| installationId | String | yes | — |  |
| appType | String | yes | — |  enum: CUSTOMER, PROVIDER |
| sessionId | String | no | — |  |
| endpoint | String | yes | — |  |
| keys.p256dh | String | yes | — |  |
| keys.auth | String | yes | — |  |
| userAgent | String | no | — |  |
| status | String | no | — |  enum: active, revoked, expired |
| lastError | String | no | — |  |
| lastSuccessAt | Date | no | — |  |
| _id | ObjectId | no | — |  |
| createdAt | Date | no | — |  |
| updatedAt | Date | no | — |  |
| __v | Number | no | — |  |

Indexes:
- \`{"keys": {"userId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"endpoint": 1, "appType": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"userId": 1, "appType": 1, "status": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"userId": 1, "installationId": 1, "appType": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"sessionId": 1}, "unique": false, "partial": null, "sparse": false, "ttl": null}\`

## 06 • Operational controls

### Counter — \`counters\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| _id | String | yes | — |  |
| seq | Number | no | — |  |

Indexes:
- No explicit schema indexes.

### RateLimitBucket — \`ratelimitbuckets\`

| Field path | Type | Required | Unique¹ | Reference / enum |
|---|---|---|---|---|
| key | String | yes | yes |  |
| count | Number | no | — |  |
| resetAt | Date | yes | — |  |
| _id | ObjectId | no | — |  |

Indexes:
- \`{"keys": {"key": 1}, "unique": true, "partial": null, "sparse": false, "ttl": null}\`
- \`{"keys": {"resetAt": 1}, "unique": false, "partial": null, "sparse": false, "ttl": 0}\`

¹ Unique field option; compound and partial indexes are listed separately.

## Relationship inventory

| Source | Path | Target | Kind | Source end | Target end |
|---|---|---|---|---|---|
| BillingAuditLog | entityId | Polymorphic entity (by entityType) | Logical ID (not ref) | 0..N | 0..1 |
| BillingAuditLog | actorId | User | Mongoose ref | 0..N | 0..1 |
| BillingRule | scope.categoryIds | Category | Mongoose ref | 0..N | 0..N |
| BillingRule | scope.serviceIds | Service | Mongoose ref | 0..N | 0..N |
| BillingRule | publishedBy | User | Mongoose ref | 0..N | 0..1 |
| BillingRule | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| BillingRuleVersion | ruleId | BillingRule | Mongoose ref | 0..N | 1 |
| BillingRuleVersion | changedBy | User | Mongoose ref | 0..N | 0..1 |
| BillingSettings | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| Booking | items.categoryId | Category | Logical ID (not ref) | 0..N | 0..N |
| Booking | invoiceId | Invoice | Mongoose ref | 0..N | 0..1 |
| Booking | providerOfferingId | ProviderOffering | Mongoose ref | 0..N | 0..1 |
| Booking | assignedProfessionSnapshot.professionId | ProviderProfession | Logical ID (not ref) | 0..N | 0..1 |
| Booking | items.eligibleProfessionSnapshots.professionId | ProviderProfession | Logical ID (not ref) | 0..N | 0..N |
| Booking | items.service | Service | Mongoose ref | 0..N | 0..N |
| Booking | items.serviceGroupId | Service | Logical ID (not ref) | 0..N | 0..N |
| Booking | service | Service | Mongoose ref | 0..N | 0..1 |
| Booking | items.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| Booking | items.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| Booking | archivedBy | User | Mongoose ref | 0..N | 0..1 |
| Booking | cancellationDetails.cancelledBy | User | Mongoose ref | 0..N | 0..1 |
| Booking | customerId | User | Mongoose ref | 0..N | 0..1 |
| Booking | declinedProviders | User | Mongoose ref | 0..N | 0..N |
| Booking | deletedBy | User | Mongoose ref | 0..N | 0..1 |
| Booking | notifiedProviders | User | Mongoose ref | 0..N | 0..N |
| Booking | paymentConfirmedBy | User | Mongoose ref | 0..N | 0..1 |
| Booking | preferredProvider | User | Mongoose ref | 0..N | 0..1 |
| Booking | provider | User | Mongoose ref | 0..N | 1 |
| Booking | user | User | Mongoose ref | 0..N | 1 |
| BookingMatchTrace | bookingId | Booking | Mongoose ref | 0..N | 0..1 |
| BookingMatchTrace | acceptedSummary.providerId | User | Logical ID (not ref) | 0..N | 0..1 |
| BookingMatchTrace | customerId | User | Mongoose ref | 0..N | 0..1 |
| BookingMatchTrace | distinctOfferedProviderIds | User | Logical ID (not ref) | 0..N | 0..N |
| BookingMatchTrace | events.providerId | User | Logical ID (not ref) | 0..N | 0..N |
| BookingMatchTrace | excludedCandidates.providerId | User | Logical ID (not ref) | 0..N | 0..N |
| BookingMatchTrace | offers.providerId | User | Logical ID (not ref) | 0..N | 0..N |
| BookingMessage | bookingId | Booking | Mongoose ref | 0..N | 1 |
| BookingMessage | senderId | User | Mongoose ref | 0..N | 1 |
| BookingPaymentRecord | bookingId | Booking | Mongoose ref | 0..1 | 1 |
| BookingPaymentRecord | confirmedBy | User | Mongoose ref | 0..N | 1 |
| BookingPaymentRecord | customerId | User | Mongoose ref | 0..N | 0..1 |
| BookingPaymentRecord | providerId | User | Mongoose ref | 0..N | 1 |
| Cart | items.categoryId | Category | Logical ID (not ref) | 0..N | 0..N |
| Cart | items.serviceGroupId | Service | Logical ID (not ref) | 0..N | 0..N |
| Cart | items.serviceId | Service | Logical ID (not ref) | 0..N | 0..N |
| Cart | items.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| Cart | items.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| Cart | items.providerId | User | Logical ID (not ref) | 0..N | 0..N |
| Cart | user | User | Mongoose ref | 0..1 | 1 |
| HeroConfig | primaryCategories.categoryId | Category | Mongoose ref | 0..N | 0..N |
| HeroConfig | secondaryCategories.categoryId | Category | Mongoose ref | 0..N | 0..N |
| HomeSection | cards.categoryId | Category | Mongoose ref | 0..N | 0..N |
| HomeSection | cards.serviceId | Service | Mongoose ref | 0..N | 0..N |
| HomeSection | cards.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| HomeSection | cards.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| Invoice | bookingId | Booking | Mongoose ref | 0..1 | 1 |
| Invoice | items.professionSnapshot.professionId | ProviderProfession | Logical ID (not ref) | 0..N | 0..N |
| Invoice | items.serviceGroupId | Service | Logical ID (not ref) | 0..N | 0..N |
| Invoice | serviceId | Service | Logical ID (not ref) | 0..N | 0..1 |
| Invoice | items.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| Invoice | items.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| Invoice | adjustments.createdBy | User | Mongoose ref | 0..N | 0..N |
| Invoice | customerId | User | Mongoose ref | 0..N | 1 |
| Invoice | providerId | User | Mongoose ref | 0..N | 0..1 |
| Notification | relatedEntityId | Polymorphic entity (by relatedEntityType) | Logical ID (not ref) | 0..N | 0..1 |
| Notification | recipient | User | Mongoose ref | 0..N | 1 |
| Notification | sender | User | Mongoose ref | 0..N | 0..1 |
| Notification | userId | User | Mongoose ref | 0..N | 0..1 |
| ProviderApplication | categoryConsultations.categoryId | Category | Mongoose ref | 0..N | 0..N |
| ProviderApplication | selectedOfferings.categoryId | Category | Mongoose ref | 0..N | 0..N |
| ProviderApplication | parentApplicationId | ProviderApplication | Mongoose ref | 0..N | 0..1 |
| ProviderApplication | approvedProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| ProviderApplication | categoryConsultations.professionId | ProviderProfession | Mongoose ref | 0..N | 0..N |
| ProviderApplication | selectedProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| ProviderApplication | selectedOfferings.serviceGroupId | Service | Mongoose ref | 0..N | 0..N |
| ProviderApplication | selectedOfferings.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| ProviderApplication | selectedOfferings.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| ProviderApplication | auditLog.actorId | User | Mongoose ref | 0..N | 0..N |
| ProviderApplication | documents.verifiedBy | User | Mongoose ref | 0..N | 0..N |
| ProviderApplication | reviewedBy | User | Mongoose ref | 0..N | 0..1 |
| ProviderApplication | userId | User | Mongoose ref | 0..N | 1 |
| ProviderConsultation | categoryId | Category | Mongoose ref | 0..N | 0..1 |
| ProviderConsultation | professionId | ProviderProfession | Mongoose ref | 0..N | 0..1 |
| ProviderConsultation | providerId | User | Mongoose ref | 0..N | 1 |
| ProviderLedgerEntry | bookingId | Booking | Mongoose ref | 0..N | 0..1 |
| ProviderLedgerEntry | settlementId | ProviderSettlement | Mongoose ref | 0..N | 0..1 |
| ProviderLedgerEntry | serviceId | Service / service order reference (verify application semantics) | Logical ID (not ref) | 0..N | 0..1 |
| ProviderLedgerEntry | createdBy | User | Mongoose ref | 0..N | 0..1 |
| ProviderLedgerEntry | providerId | User | Mongoose ref | 0..N | 1 |
| ProviderLedgerEntry | withdrawalId | Withdrawal | Mongoose ref | 0..N | 0..1 |
| ProviderOffering | categoryId | Category | Mongoose ref | 0..N | 1 |
| ProviderOffering | serviceGroupId | Service | Mongoose ref | 0..N | 0..1 |
| ProviderOffering | subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..1 |
| ProviderOffering | variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..1 |
| ProviderOffering | providerId | User | Mongoose ref | 0..N | 1 |
| ProviderOnboardingConfig | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| ProviderProfession | createdBy | User | Mongoose ref | 0..N | 0..1 |
| ProviderProfession | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| ProviderSettlement | providerId | User | Mongoose ref | 0..N | 1 |
| ProviderSettlement | verifiedBy | User | Mongoose ref | 0..N | 0..1 |
| PushSubscription | userId | User | Mongoose ref | 0..N | 1 |
| Review | bookingId | Booking | Mongoose ref | 0..N | 0..1 |
| Review | service | Service | Mongoose ref | 0..N | 0..1 |
| Review | serviceId | Service | Mongoose ref | 0..N | 0..1 |
| Review | customerId | User | Mongoose ref | 0..N | 0..1 |
| Review | provider | User | Mongoose ref | 0..N | 1 |
| Review | providerId | User | Mongoose ref | 0..N | 0..1 |
| Review | user | User | Mongoose ref | 0..N | 1 |
| SearchTimeoutConfig | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| Service | categoryId | Category | Mongoose ref | 0..N | 0..1 |
| Service | eligibleProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| Service | subServices.eligibleProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| Service | subServices.variants.eligibleProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| Service | variants.eligibleProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| Service | deletedBy | User | Mongoose ref | 0..N | 0..1 |
| Service | provider | User | Mongoose ref | 0..N | 1 |
| ServiceDetail | serviceId | Service | Mongoose ref | 0..N | 1 |
| ServiceDetail | subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..1 |
| ServiceDetail | updatedBy | User | Mongoose ref | 0..N | 0..1 |
| SupportMessage | bookingId | Booking | Mongoose ref | 0..N | 0..1 |
| SupportMessage | threadId | SupportThread | Mongoose ref | 0..N | 1 |
| SupportMessage | senderId | User | Mongoose ref | 0..N | 1 |
| SupportThread | bookingId | Booking | Mongoose ref | 0..N | 0..1 |
| SupportThread | customerId | User | Mongoose ref | 0..N | 1 |
| SupportThread | resolvedBy | User | Mongoose ref | 0..N | 0..1 |
| User | providerDetails.categoryConsultations.categoryId | Category | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.categoryConsultations.categoryId | Category | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.categoryId | Category | Mongoose ref | 0..N | 0..N |
| User | providerDetails.selectedCategoryIds | Category | Mongoose ref | 0..N | 0..N |
| User | providerDetails.approvedProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryConsultations.professionId | ProviderProfession | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.categoryConsultations.professionId | ProviderProfession | Mongoose ref | 0..N | 0..N |
| User | providerDetails.pendingProfessionIds | ProviderProfession | Mongoose ref | 0..N | 0..N |
| User | favorites | Service | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.selectedOptions.service | Service | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.selectedServices | Service | Mongoose ref | 0..N | 0..N |
| User | providerDetails.selectedOptions.service | Service | Mongoose ref | 0..N | 0..N |
| User | providerDetails.selectedServices | Service | Mongoose ref | 0..N | 0..N |
| User | providerDetails.categoryRequests.selectedOptions.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| User | providerDetails.selectedOptions.subServiceId | Service.subServices | Logical ID (not ref) | 0..N | 0..N |
| User | providerDetails.categoryRequests.selectedOptions.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| User | providerDetails.selectedOptions.variantId | Service.variants / subServices.variants | Logical ID (not ref) | 0..N | 0..N |
| User | providerDetails.categoryRequests.reviewedBy | User | Mongoose ref | 0..N | 0..N |
| User | savedProviders | User | Mongoose ref | 0..N | 0..N |
| Withdrawal | processedBy | User | Mongoose ref | 0..N | 0..1 |
| Withdrawal | providerId | User | Mongoose ref | 0..N | 0..1 |
| Withdrawal | user | User | Mongoose ref | 0..N | 1 |