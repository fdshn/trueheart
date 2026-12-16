"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createS3Client = createS3Client;
const client_s3_1 = require("@aws-sdk/client-s3");
function createS3Client(config) {
    return new client_s3_1.S3Client({
        endpoint: config.endpoint,
        region: config.region,
        credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
        },
        forcePathStyle: true,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
    });
}
//# sourceMappingURL=s3-client.js.map