{
  description = "Development and local package checks for Peanut (pi and OpenCode)";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      forSystems = nixpkgs.lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      project = forSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          node = pkgs.nodejs_24;
          deps = pkgs.importNpmLock.buildNodeModules {
            npmRoot = ./.;
            nodejs = node;
            derivationArgs = {
              npmFlags = [ "--ignore-scripts" ];
              postPatch = ''
                mkdir -p core packages/pi packages/opencode
                cp ${./core/package.json} core/package.json
                cp ${./packages/pi/package.json} packages/pi/package.json
                cp ${./packages/opencode/package.json} packages/opencode/package.json
              '';
              postInstall = ''
                rm -f $out/node_modules/peanut-core $out/node_modules/pi-peanut $out/node_modules/opencode-peanut
              '';
            };
          };
          tools = [
            node
          ]
          ++ (with pkgs; [
            git
            ripgrep
            oxlint
            prettier
            nixfmt
            actionlint
            shellcheck
          ]);
          build =
            name: command:
            pkgs.runCommand "peanut-${name}"
              {
                nativeBuildInputs = tools;
              }
              ''
                export HOME="$TMPDIR/home" npm_config_offline=true
                mkdir -p "$HOME" "$out"
                cp -R ${./.} source
                chmod -R u+w source
                cd source
                mkdir -p node_modules
                for entry in ${deps}/node_modules/* ${deps}/node_modules/.[!.]*; do
                  [ -e "$entry" ] || [ -L "$entry" ] || continue
                  base=$(basename "$entry")
                  case "$base" in
                    peanut-core|pi-peanut|opencode-peanut) continue ;;
                  esac
                  ln -s "$entry" "node_modules/$base"
                done
                ln -s ../core node_modules/peanut-core
                ln -s ../packages/pi node_modules/pi-peanut
                ln -s ../packages/opencode node_modules/opencode-peanut
                export PATH="$PWD/node_modules/.bin:$PATH"
                ${command}
              '';
          piPackage = build "pi-package" ''
            mkdir -p stage/node_modules/peanut-core
            cp -R packages/pi/package.json packages/pi/README.md packages/pi/LICENSE packages/pi/index.ts packages/pi/src stage/
            cp -R core/package.json core/src core/agents core/knowledge core/vendor stage/node_modules/peanut-core/
            cp -R ${deps}/node_modules/pi-goal-x stage/node_modules/
            chmod -R u+w stage
            (cd stage && npm pack --ignore-scripts --pack-destination "$out")
          '';
          opencodePackage = build "opencode-package" ''
            mkdir -p stage/node_modules/peanut-core
            cp -R packages/opencode/package.json packages/opencode/README.md packages/opencode/LICENSE packages/opencode/src stage/
            cp -R core/package.json core/src core/agents core/knowledge core/vendor stage/node_modules/peanut-core/
            chmod -R u+w stage
            (cd stage && npm pack --ignore-scripts --pack-destination "$out")
          '';
          checks = {
            test = build "test" "npm test";
            typecheck = build "typecheck" "npm run check";
            lint = build "lint" ''
              oxlint --deny-warnings core/src core/test packages/pi/index.ts packages/pi/src packages/pi/test packages/opencode/src packages/opencode/test test scripts
              actionlint .github/workflows/*.yml
              shellcheck scripts/*.sh
            '';
            format = build "format" ''
              nixfmt --check flake.nix
              prettier --check core/src core/test packages/pi/index.ts packages/pi/src packages/pi/test packages/opencode/src packages/opencode/test test scripts/*.mjs tsconfig.json packages/opencode/tsconfig.json package.json core/package.json packages/pi/package.json packages/opencode/package.json .github/workflows/*.yml
            '';
            package-check = build "package-check" "bash scripts/check-package.sh ${piPackage}/*.tgz";
            opencode-package-check = build "opencode-package-check" "bash scripts/check-opencode-package.sh ${opencodePackage}/*.tgz";
          };
        in
        {
          inherit checks;
          packages = checks // {
            inherit node;
            package = piPackage;
            pi-package = piPackage;
            opencode-package = opencodePackage;
            default = piPackage;
          };
          shell = pkgs.mkShellNoCC {
            packages = tools;
            shellHook = ''
              if [ ! -e node_modules ] || [ -L node_modules ]; then
                rm -f node_modules
                mkdir -p node_modules
                for entry in ${deps}/node_modules/* ${deps}/node_modules/.[!.]*; do
                  [ -e "$entry" ] || [ -L "$entry" ] || continue
                  ln -s "$entry" "node_modules/$(basename "$entry")"
                done
                ln -s ../core node_modules/peanut-core
                ln -s ../packages/pi node_modules/pi-peanut
                ln -s ../packages/opencode node_modules/opencode-peanut
              else
                echo 'Using existing node_modules; move it aside and re-enter for Nix-managed dependencies.' >&2
              fi
              export PATH="$PWD/node_modules/.bin:$PATH"
            '';
          };
        }
      );
    in
    {
      packages = forSystems (s: project.${s}.packages);
      checks = forSystems (s: project.${s}.checks);
      devShells = forSystems (s: {
        default = project.${s}.shell;
      });
    };
}
