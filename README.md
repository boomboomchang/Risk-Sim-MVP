# RiskSim MVP

React + Vite project for the Risk Simulator.

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

Build output in `dist/`.

## Deploy to AWS S3 + CloudFront

1. Create S3 bucket and enable static website hosting.
2. Sync build files:

```bash
aws s3 sync dist/ s3://<your-bucket> --delete
```

3. Create CloudFront distribution with the S3 bucket as origin.
4. Set default root object: `index.html`.
5. Add custom error response: 404 -> 200, response page `/index.html`.
6. Invalidate cache after updates:

```bash
aws cloudfront create-invalidation --distribution-id <ID> --paths "/*"
```

Alternative: use AWS Amplify Hosting for CI/CD deployment.
