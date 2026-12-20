# Release checklist

The main repository is [idcmesh/OpenFabric](https://github.com/idcmesh/OpenFabric). README links and the package homepage open the [IDCmesh calculator](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator). The standalone web client reads both destinations from package.json.

1. Confirm rights to offer the adapted source under MIT and retain the original attribution and notices. Review the public tree and avoid including credentials, partner materials or customer designs.
2. Run **npm ci**, **npm run check**, **npm run examples** and inspect the resulting git diff. Verify the package contents with **npm pack --dry-run**. The actual **npm pack** archive installs locally with **npm install ./gpu-fabric-planner-2.0.0.tgz**.
3. Review the diff against the remote main branch, including its existing LICENSE. Merge approved changes via a pull request. Use the topics below and set the repository website to the IDCmesh calculator.
4. GitHub Pages is an optional standalone mirror. Select GitHub Actions in Settings → Pages, then run **Publish planner to GitHub Pages**. Only dist/site is uploaded. Test subpath navigation, the source link and a shared design on the mirror. The IDCmesh tool is deployed separately.
5. Serve locally with **npm start**. In a separate macOS terminal run **/usr/bin/safaridriver -p 4444**. Use **npm run test:safari** to run the native desktop and narrow-width checks. Screenshots and results go under test-results/safari.
6. If publishing to npm, verify the package name and maintainer identity, review the generated tarball and release separately. Neither workflow publishes packages to npm. A local tarball can be run with npx before any publication.

Topics

~~~text
ai-infrastructure gpu-cluster infiniband roce nvidia data-center optics fiber-optics network-topology bom-calculator
~~~
